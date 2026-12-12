// 规则计算引擎：给一笔消费，算出用户每张卡、每种支付方式实际能省多少，排好序。
// 全部是确定的代码计算，同样的输入永远得到同样的结果；不调用大模型。
//
// 流程：每张卡 → 每种支付方式 → 每条活动（适不适用 → 门槛 → 比例 → 上限 → 报名）
//      → 叠加（默认都叠加，条款写明不同享的才排除）→ 减手续费 → 换成人民币 → 排序

import { isExcluded } from "./exclusion";
import type { CampaignRecord, CardRecord } from "../card-schema";
import { campaignsForCard } from "../card-library";
import { convert, type FxTable } from "../fx";
import type { Currency, Money } from "../money";
import { findMerchantNote, type MerchantNote } from "../merchants";
import { campaignMatches } from "./match";
import { computeReward, usageKey } from "./reward";
import type {
  CardOption,
  PaymentMethod,
  Recommendation,
  RewardLine,
  SpendQuery,
  UserState,
} from "./types";

export interface Library {
  cards: CardRecord[];
  campaigns: CampaignRecord[];
  merchantNotes?: MerchantNote[]; // 商户备注表（lib/merchants.ts），不传就不提醒
}

// 活动是按商户类别认的（不是点名的商户），而这家商户在这个类别上可能不算数：返回提醒
function categoryDoubt(
  campaign: CampaignRecord,
  query: SpendQuery,
  notes: MerchantNote[] | undefined,
): string | null {
  const include = campaign.merchants.include;
  if (include === "不限" || !query.category) return null;
  if (!include.categories.includes(query.category)) return null;
  const note = findMerchantNote(notes ?? [], query.merchant);
  return note?.doubtfulCategories.includes(query.category) ? note.note : null;
}

const cny = (amount: number): Money => ({ amount, currency: "CNY" });

// 这笔钱入账时是什么币种。入账方式没确认的，按国内卡最常见的人民币入账估算，并提醒
function postedCurrency(
  card: CardRecord,
  spend: Currency,
): { currency: Currency; assumed: boolean } {
  const billing = card.billing;
  switch (billing.mode) {
    case "人民币入账":
      return { currency: "CNY", assumed: false };
    case "单一外币":
      return { currency: billing.currency, assumed: false };
    case "多币种":
      return { currency: spend, assumed: false };
    case "未确认":
      return { currency: "CNY", assumed: true };
  }
}

function methodsFor(card: CardRecord, query: SpendQuery): PaymentMethod[] {
  const direct: PaymentMethod =
    query.channel === "线下" ? "刷实体卡" : "网页填卡";
  return card.applePay && query.applePayAccepted
    ? ["Apple Pay", direct]
    : [direct];
}

// 默认都能叠加；任意一方写了"全部"（不和任何活动叠加），或写了"不和对方同享"，就不能一起拿
export function canStack(a: CampaignRecord, b: CampaignRecord): boolean {
  const blocks = (x: CampaignRecord, y: CampaignRecord) =>
    x.exclusiveWith === "全部" || x.exclusiveWith.includes(y.id);
  return !blocks(a, b) && !blocks(b, a);
}

type Candidate = { line: RewardLine; campaign: CampaignRecord };

// 叠加：按返现从多到少挑，和已挑的某一条不能同享的就跳过，记下是被谁挡住的
function pickStack(lines: Candidate[]) {
  const sorted = [...lines].sort(
    (a, b) => b.line.amountCny.amount - a.line.amountCny.amount,
  );
  const picked: Candidate[] = [];
  const blocked: { item: Candidate; by: Candidate }[] = [];
  for (const item of sorted) {
    const by = picked.find((p) => !canStack(p.campaign, item.campaign));
    if (by) blocked.push({ item, by });
    else picked.push(item);
  }
  return { picked, blocked };
}

const sumCny = (lines: RewardLine[]) =>
  lines.reduce((total, line) => total + line.amountCny.amount, 0);

export function evaluateCard(
  card: CardRecord,
  method: PaymentMethod,
  query: SpendQuery,
  user: UserState,
  library: Library,
  fx: FxTable,
): CardOption {
  const warnings: string[] = [];
  const { currency: postedCur, assumed } = postedCurrency(
    card,
    query.amount.currency,
  );
  if (assumed) warnings.push("入账方式未确认，按人民币入账估算");
  const posted = convert(query.amount, postedCur, fx);

  // 货币转换费：消费币种和入账币种一样就不用换汇，没有这笔费
  let fxFee: Money | null = cny(0);
  if (postedCur !== query.amount.currency) {
    if (card.fxFeeRate === "未确认") {
      fxFee = null;
      warnings.push("货币转换费率未确认，没算进去");
    } else {
      fxFee = convert(
        {
          amount: Math.round(posted.amount * card.fxFeeRate),
          currency: postedCur,
        },
        "CNY",
        fx,
      );
    }
  }

  const counted: { line: RewardLine; campaign: CampaignRecord }[] = [];
  const notEnrolled: { line: RewardLine; campaign: CampaignRecord }[] = [];
  const others: RewardLine[] = [];

  for (const { campaign, level } of campaignsForCard(
    card,
    library.campaigns,
    query.date,
  )) {
    const base = {
      campaignId: campaign.id,
      title: campaign.title,
      level,
      needEnroll: campaign.needEnroll,
      sourceType: campaign.source.type,
    };
    const match = campaignMatches(campaign, query, method);
    // 用户核对账单时确认过这家店不在这个活动范围（M5 第 5 小步）：照规则看适用，也按不适用算
    if (match.ok && isExcluded(user.excluded, campaign.id, query.merchant)) {
      others.push({
        ...base,
        status: "不适用",
        amount: cny(0),
        amountCny: cny(0),
        reasons: ["你核对账单时确认过：这家店不在这个活动范围"],
      });
      continue;
    }
    if (!match.ok) {
      others.push({
        ...base,
        status: match.uncertain ? "可能适用" : "不适用",
        amount: cny(0),
        amountCny: cny(0),
        reasons: [match.reason],
      });
      continue;
    }

    const calc = computeReward(
      campaign,
      query,
      postedCur,
      user.usage[usageKey(campaign, card.id)],
      fx,
    );
    const line: RewardLine = {
      ...base,
      status: "计入",
      amount: calc.amount,
      amountCny: convert(calc.amount, "CNY", fx),
      reasons: calc.reasons,
      capRemaining: calc.capRemaining,
      uncappedCny: calc.uncapped && convert(calc.uncapped, "CNY", fx),
    };
    if (calc.status !== "ok") {
      others.push({ ...line, status: calc.status });
    } else if (
      campaign.needEnroll === "需要" &&
      !user.enrolledCampaignIds.includes(campaign.id)
    ) {
      notEnrolled.push({
        line: {
          ...line,
          status: "未报名",
          reasons: [...line.reasons, "需要先报名"],
        },
        campaign,
      });
    } else {
      if (campaign.needEnroll === "未确认")
        line.reasons.push("是否需要报名未确认，建议先在 App 里看一眼");
      counted.push({ line, campaign });
    }
  }

  const { picked, blocked } = pickStack(counted);
  for (const { item, by } of blocked) {
    others.push({
      ...item.line,
      status: "不可叠加",
      reasons: [
        ...item.line.reasons,
        item.campaign.exclusiveWith === "全部" ||
        by.campaign.exclusiveWith === "全部"
          ? `条款不允许和其他活动叠加，只算返得最多的"${by.line.title}"`
          : `条款写明不能和"${by.line.title}"同享`,
      ],
    });
  }

  const fee = fxFee?.amount ?? 0;
  const rewards = picked.map((p) => p.line);
  // 算进去的活动照常算（用户多半还是会刷这张），但提醒可能拿不到（B20）
  for (const { campaign } of picked) {
    const doubt = categoryDoubt(campaign, query, library.merchantNotes);
    if (doubt) warnings.push(`${doubt}，"${campaign.title}"可能拿不到`);
  }
  const ifEnrolled = pickStack([...counted, ...notEnrolled]).picked.map(
    (p) => p.line,
  );
  // 要多省这些，得报哪几个活动
  const enrollForMore = ifEnrolled
    .filter((line) => line.status === "未报名")
    .map((line) => ({ campaignId: line.campaignId, title: line.title }));

  return {
    cardId: card.id,
    method,
    posted,
    fxFee,
    rewards,
    others: [...notEnrolled.map((n) => n.line), ...others],
    saving: cny(sumCny(rewards) - fee),
    savingIfEnrolled: cny(sumCny(ifEnrolled) - fee),
    enrollForMore,
    warnings,
  };
}

export function recommend(
  query: SpendQuery,
  user: UserState,
  library: Library,
  fx: FxTable,
): Recommendation {
  const options: CardOption[] = [];
  for (const id of user.cardIds) {
    const card = library.cards.find((c) => c.id === id);
    if (!card) continue;
    // 一张卡只留最划算的支付方式；一样划算时用排在前面的 Apple Pay
    let best: CardOption | null = null;
    for (const method of methodsFor(card, query)) {
      const option = evaluateCard(card, method, query, user, library, fx);
      if (!best || option.saving.amount > best.saving.amount) best = option;
    }
    if (best) options.push(best);
  }

  // 省得多的排前面；一样多时，要提醒的事少的排前面
  options.sort(
    (a, b) =>
      b.saving.amount - a.saving.amount ||
      a.warnings.length - b.warnings.length,
  );
  const best = options[0] ?? null;

  // 有没有哪张卡"报名后"会比现在的第一名还划算
  let enrollTip: Recommendation["enrollTip"] = null;
  for (const option of options) {
    const extra = option.savingIfEnrolled.amount - (best?.saving.amount ?? 0);
    if (extra <= 0 || (enrollTip && extra <= enrollTip.extra.amount)) continue;
    enrollTip = {
      cardId: option.cardId,
      campaigns: option.enrollForMore,
      extra: cny(extra),
    };
  }

  return {
    query,
    options,
    best,
    alternative: options[1] ?? null,
    enrollTip,
    fx: { date: fx.date, provider: fx.provider, isFallback: fx.isFallback },
  };
}
