// 活动进度联动（M4 第 4 小步，PRD F4）：从交易记录算出每笔返多少、每个活动这个周期用了多少额度。
//
// 交易记录是唯一的事实来源；返现、进度都是每次从交易算出来的，不另外存一份。
// 这样选了卡、补了类别、来了退款，进度自动就对了，不会出现"交易改了、进度没跟着改"。
//
// 怎么算：按时间先后，一笔一笔交给规则引擎（lib/recommend/engine.ts 的 evaluateCard），
// 算每一笔时带上"这笔之前、同一周期已经用掉的额度"，每月封顶、累计门槛就能按真实顺序算对。
// - 待确认的交易也算（项目主人定，2026-12-05）：剩余额度宁可算少，推荐时不会把快用完的额度当成还有；页面上单独标"含待确认"；
// - 退款：找到原来那笔消费，按退款占的比例，把那笔算进的返现和已刷扣回（扣返现向上取整，宁可少算）；找不到就不扣，提示核对账单时再看；
// - 商户类别：表里有的以表为准，表里没有的用模型猜的（category.ts）；说不准的，按类别认的活动先不算；
// - 对话里说的、还没和 Apple Pay 或短信对上的那笔（claims.ts）：不算，对上了或用户确认了再算（项目主人定）。
// 全部是确定的代码计算，不调模型。

import { campaignsForCard } from "../card-library";
import type { CampaignRecord, CardRecord } from "../card-schema";
import { convert, type FxTable } from "../fx";
import { formatMoney, type Currency, type Money } from "../money";
import { evaluateCard, type Library } from "../recommend/engine";
import { usageKey } from "../recommend/reward";
import type {
  CampaignUsage,
  CapPer,
  PaymentMethod,
  RewardLine,
  SpendQuery,
  UserState,
} from "../recommend/types";
import type { CampaignProgress, CashbackKind } from "../types";
import { labelKey } from "./card-match";
import { categoryOf, type CategoryInfo } from "./category";
import { openClaim } from "./claims";
import { rebateNote } from "./rebate";
import { seenBy, type StatementCheck, type Transaction } from "./types";
import type { MerchantExclusion } from "../recommend/exclusion";

export interface ProgressInput {
  transactions: Transaction[];
  excluded?: MerchantExclusion[]; // 核对账单时确认过"这家不在活动范围"的（M5 第 5 小步）
  cardIds: string[];
  enrolledCampaignIds: string[];
  library: Library;
  fx: FxTable;
  today: string;
}

// 交易页上每笔交易的返现说明
export interface TxnCashback {
  kind: CashbackKind;
  note: string;
  counted?: string[]; // 这笔算进了哪几个活动（usageKey，和进度卡片的 id 一样）；对话里说额度还剩多少时用
  expected?: Money; // 按规则这笔预计返多少（人民币），返利短信核对时用（M5 第 2 小步）
  // 按活动拆开的预计返现（人民币）：一笔同时算进两个活动时，银行一般每个活动各返一行（M5 第 4 小步，账单核对用）
  expectedLines?: { key: string; amount: Money }[];
}

export interface ProgressResult {
  perTxn: Record<string, TxnCashback>;
  usage: UserState["usage"]; // 截至今天、各活动当前周期用掉的额度：交给规则引擎和对话里的查进度
  progress: CampaignProgress[]; // 交易页上的活动进度卡片
}

export type Period = Exclude<CapPer, "笔">;
const PERIODS: Period[] = ["周", "月", "季", "年", "活动期"];
const SPEND_PERIODS = ["月", "季", "活动期"] as const;

const CURRENT: Record<Period, string> = {
  周: "本周",
  月: "本月",
  季: "本季",
  年: "今年",
  活动期: "活动期内",
};
const EVERY: Record<Period, string> = {
  周: "每周",
  月: "每月",
  季: "每季",
  年: "每年",
  活动期: "活动期",
};
const THRESHOLD_PERIOD: Record<string, Period> = {
  月累计: "月",
  季累计: "季",
  活动期累计: "活动期",
};

// 消费币种对应的消费地：活动写"境外"的，中国内地以外都算；写具体国家的要对得上
const REGION: Record<Currency, string> = {
  AUD: "澳大利亚",
  NZD: "新西兰",
  USD: "美国",
  JPY: "日本",
  GBP: "英国",
  EUR: "欧洲",
  HKD: "中国香港",
  CNY: "中国内地",
};

// 一笔交易对一个活动的贡献：返了多少、刷了多少（退款是负数）
interface Entry {
  key: string; // usageKey：按户算的是活动 id，按卡算的是"活动 id:卡 id"
  date: string; // 记在哪一天的周期里（退款记在原交易那天）
  earned: Money;
  spent: Money;
  pending: boolean;
}

interface Totals {
  earned?: Money;
  pending?: Money;
  spent?: Money;
}
type TotalsByKey = Map<string, Partial<Record<Period, Totals>>>;

const zero = (currency: Currency): Money => ({ amount: 0, currency });
const cny = (amount: number): Money => ({ amount, currency: "CNY" });

// 周从周一开始（银行说的"自然周"）。账单核对查"额度满了"时也用（lib/statement/reasons.ts）
export function periodId(per: Period, date: string): string {
  switch (per) {
    case "周": {
      const d = new Date(`${date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      return d.toISOString().slice(0, 10);
    }
    case "月":
      return date.slice(0, 7);
    case "季":
      return `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`;
    case "年":
      return date.slice(0, 4);
    case "活动期":
      return "all";
  }
}

function add(total: Money | undefined, more: Money, fx: FxTable): Money {
  if (!total) return { ...more };
  return {
    amount: total.amount + convert(more, total.currency, fx).amount,
    currency: total.currency,
  };
}

// 和 date 在同一个周、月、季……里的贡献加起来
function totalsAt(entries: Entry[], date: string, fx: FxTable): TotalsByKey {
  const result: TotalsByKey = new Map();
  for (const e of entries) {
    const byPer = result.get(e.key) ?? {};
    for (const per of PERIODS) {
      if (periodId(per, e.date) !== periodId(per, date)) continue;
      const t = (byPer[per] ??= {});
      t.earned = add(t.earned, e.earned, fx);
      if (e.pending) t.pending = add(t.pending, e.earned, fx);
      t.spent = add(t.spent, e.spent, fx);
    }
    result.set(e.key, byPer);
  }
  return result;
}

const atLeastZero = (m: Money): Money => ({
  amount: Math.max(0, m.amount),
  currency: m.currency,
});

function toUsage(totals: TotalsByKey): UserState["usage"] {
  const usage: UserState["usage"] = {};
  for (const [key, byPer] of totals) {
    const u: CampaignUsage = { earned: {}, spent: {}, pendingEarned: {} };
    for (const per of PERIODS) {
      const t = byPer[per];
      if (t?.earned) u.earned![per] = atLeastZero(t.earned);
      if (t?.pending && t.pending.amount > 0) u.pendingEarned![per] = t.pending;
    }
    for (const per of SPEND_PERIODS) {
      const t = byPer[per];
      if (t?.spent) u.spent![per] = atLeastZero(t.spent);
    }
    usage[key] = u;
  }
  return usage;
}

// 怎么付的：Apple Pay 报过的就是 Apple Pay；只有短信或手动补录的，按刷实体卡（短信写了网上支付、或网购商户，按网上付）
function howPaid(
  tx: Transaction,
  info: CategoryInfo,
): { method: PaymentMethod; channel: "线下" | "线上" } {
  const online = info.onlineOnly || !!tx.sms?.online;
  if (seenBy(tx).includes("apple_pay"))
    return { method: "Apple Pay", channel: online ? "线上" : "线下" };
  return online
    ? { method: "网页填卡", channel: "线上" }
    : { method: "刷实体卡", channel: "线下" };
}

// 先按日期、时间排；没有时间的（手动补录）排在当天最后；再按记入的先后
export const orderKey = (t: Transaction) =>
  `${t.localDate} ${t.localTime ?? "23:59"} ${t.history[0]?.at ?? ""}`;

const sumCny = (lines: RewardLine[]) =>
  lines.reduce((total, line) => total + line.amountCny.amount, 0);

// 一笔消费的返现说明
function purchaseNote(
  rewards: RewardLine[],
  others: RewardLine[],
  info: CategoryInfo,
  joined: (line: RewardLine) => boolean,
): TxnCashback {
  // 类别说不准时只提参加着的活动：没报名的活动本来就拿不到，提了只是干扰
  const unsure = others.filter((l) => l.status === "可能适用" && joined(l));
  let result: TxnCashback;
  if (rewards.length) {
    result = {
      kind: "expected",
      note: `预计返 ${formatMoney(cny(sumCny(rewards)))}`,
    };
    if (unsure.length)
      result.note += `；不确定这家店算哪类，"${unsure[0].title}"先没算`;
  } else {
    const notEnrolled = others
      .filter((l) => l.status === "未报名")
      .sort((a, b) => b.amountCny.amount - a.amountCny.amount);
    if (notEnrolled.length)
      result = {
        kind: "missed",
        note: `没报名"${notEnrolled[0].title}"，报了这笔能返 ${formatMoney(notEnrolled[0].amountCny)}`,
      };
    else if (unsure.length)
      result = { kind: "unknown", note: "不确定这家店算哪类，返现先不算" };
    else if (others.some((l) => l.status === "已封顶"))
      result = { kind: "none", note: "活动额度用完了，这笔没有返现" };
    else if (others.some((l) => l.status === "未达门槛")) {
      const line = others.find((l) => l.status === "未达门槛")!;
      result = { kind: "none", note: `没到门槛：${line.reasons.at(-1)}` };
    } else result = { kind: "none", note: "这笔没有能参加的活动" };
  }
  if (info.guessed && info.category)
    result.note += ` · 按${info.category}算（类别是猜的）`;
  return result;
}

// 和账单核对过的那笔怎么说：账单上返了钱的，和预计比（同短信的说法）；没返的，按用户确认的情况说
function checkedNote(
  checked: StatementCheck,
  expected: Money,
  base: TxnCashback,
  fx: FxTable,
): Partial<TxnCashback> {
  if (checked.cashback)
    return rebateNote(
      expected,
      {
        amount: checked.cashback,
        localDate: "",
        localTime: null,
        bank: "",
        tail: "",
      },
      fx,
    );
  if (checked.outcome === "not_yet")
    return { note: `${base.note} · 核对过账单，返现还没到` };
  if (checked.outcome === "accept")
    return expected.amount > 0
      ? { note: `${base.note} · 核对过账单：有一部分不返（${checked.why ?? "确认过"}）` }
      : {
          kind: "none",
          note: `核对过账单：银行没返（${checked.why ?? "确认过"}）`,
        };
  return {};
}

interface Done {
  tx: Transaction;
  made: Entry[];
  refunded: number; // 已经退了多少（原交易币种的最小单位）
}

// 退款对应的是哪笔消费：同一张卡、在它之前、还没退完；先找同一家店，再找同一类，都取最近的一笔
function findOriginal(
  tx: Transaction,
  done: Done[],
  fx: FxTable,
): { d: Done; amount: number } | null {
  const info = categoryOf(tx);
  const key = labelKey(tx.merchant);
  const candidates = done
    .map((d) => ({
      d,
      amount: convert(tx.amount, d.tx.amount.currency, fx).amount,
    }))
    .filter(
      ({ d, amount }) =>
        d.tx.cardId === tx.cardId && d.tx.amount.amount - d.refunded >= amount,
    )
    .reverse();
  const sameShop = (d: Done) => {
    const other = categoryOf(d.tx);
    if (info.name && other.name) return info.name === other.name;
    const k = labelKey(d.tx.merchant);
    return (
      key.length >= 3 && k.length >= 3 && (k.includes(key) || key.includes(k))
    );
  };
  return (
    candidates.find(({ d }) => sameShop(d)) ??
    candidates.find(
      ({ d }) => !!info.category && categoryOf(d.tx).category === info.category,
    ) ??
    null
  );
}

function refundNote(
  tx: Transaction,
  done: Done[],
  entries: Entry[],
  fx: FxTable,
): TxnCashback {
  const found = findOriginal(tx, done, fx);
  if (!found)
    return {
      kind: "none",
      note: "退款：没找到原来那笔消费，进度里没扣，核对账单时再看",
    };
  const { d, amount } = found;
  const ratio = amount / d.tx.amount.amount;
  d.refunded += amount;
  const pending = tx.status === "pending";
  let back = 0;
  for (const e of d.made) {
    // 扣回的返现向上取整：宁可少算已返，不多算
    const earned = Math.ceil(e.earned.amount * ratio - 1e-9);
    entries.push({
      key: e.key,
      date: e.date,
      earned: { amount: -earned, currency: e.earned.currency },
      spent: {
        amount: -Math.round(e.spent.amount * ratio),
        currency: e.spent.currency,
      },
      pending,
    });
    back += convert(
      { amount: earned, currency: e.earned.currency },
      "CNY",
      fx,
    ).amount;
  }
  const which = `${d.tx.localDate} ${d.tx.merchant} 那笔`;
  return back > 0
    ? {
        kind: "none",
        note: `退款，进度里扣回 ${formatMoney(cny(back))}（${which}）`,
      }
    : { kind: "none", note: `退款，${which}本来就没有返现，不用扣` };
}

// 返现按什么币种显示：有上限的看上限，固定金额的看活动写的币种，其余按入账币种
function rewardCurrencyOf(
  campaign: CampaignRecord,
  card: CardRecord,
  spend: Currency,
): Currency {
  if (campaign.caps[0]) return campaign.caps[0].amount.currency;
  if (campaign.reward.type === "固定金额")
    return campaign.reward.amount.currency;
  const billing = card.billing;
  if (billing.mode === "单一外币") return billing.currency;
  if (billing.mode === "多币种") return spend;
  return "CNY";
}

// 一张进度卡：有上限的，按剩得最少的那条上限的周期显示（比如"本月已返 / 每月上限"）；
// 没上限的有累计门槛就按门槛的周期，都没有就按整个活动期
function progressItem(
  campaign: CampaignRecord,
  card: CardRecord,
  key: string,
  byPer: Partial<Record<Period, Totals>> | undefined,
  spendCurrency: Currency,
  fx: FxTable,
): CampaignProgress {
  const leftCny = (cap: CampaignRecord["caps"][number]) => {
    const used = byPer?.[cap.per as Period]?.earned;
    return convert(
      {
        amount:
          cap.amount.amount -
          (used ? convert(used, cap.amount.currency, fx).amount : 0),
        currency: cap.amount.currency,
      },
      "CNY",
      fx,
    ).amount;
  };
  const cap = campaign.caps
    .filter((c) => c.per !== "笔")
    .sort((a, b) => leftCny(a) - leftCny(b))[0];
  const per: Period = cap
    ? (cap.per as Period)
    : ((campaign.threshold && THRESHOLD_PERIOD[campaign.threshold.basis]) ??
      "活动期");
  const t = byPer?.[per];
  const currency = rewardCurrencyOf(campaign, card, spendCurrency);
  const pending = t?.pending && convert(t.pending, currency, fx);
  return {
    id: key,
    cardId: card.id,
    campaignTitle: campaign.title,
    enrolled: true,
    spent: atLeastZero(
      t?.spent ? convert(t.spent, spendCurrency, fx) : zero(spendCurrency),
    ),
    earned: atLeastZero(
      t?.earned ? convert(t.earned, currency, fx) : zero(currency),
    ),
    cap: cap?.amount,
    endDate: campaign.endDate,
    periodLabel: CURRENT[per],
    capLabel: cap ? `${EVERY[per]}上限` : undefined,
    pending: pending && pending.amount > 0 ? pending : undefined,
    enrollUnconfirmed: campaign.needEnroll === "未确认" || undefined,
  };
}

export function computeProgress(input: ProgressInput): ProgressResult {
  const { library, fx } = input;
  const byId = new Map(library.campaigns.map((c) => [c.id, c]));
  const entries: Entry[] = [];
  const done: Done[] = [];
  const perTxn: Record<string, TxnCashback> = {};
  const sorted = [...input.transactions].sort((a, b) =>
    orderKey(a).localeCompare(orderKey(b)),
  );

  for (const tx of sorted) {
    // 没配上消费的返利到账（M5 第 2 小步）：不是消费，不进活动进度
    if (tx.kind === "rebate") {
      perTxn[tx.id] = {
        kind: "received",
        note: "返利到账，没找到对应的那笔消费",
      };
      continue;
    }
    if (openClaim(tx)) {
      perTxn[tx.id] = {
        kind: "unknown",
        note: "对话里说刷了这笔，48 小时没等到 Apple Pay 或银行短信：是真的就选卡确认，记错了就删掉",
      };
      continue;
    }
    const card = library.cards.find((c) => c.id === tx.cardId);
    if (!card || !input.cardIds.includes(card.id)) {
      perTxn[tx.id] = {
        kind: "unknown",
        note: "选好是哪张卡，才能算返现",
      };
      continue;
    }
    if (tx.kind === "refund") {
      perTxn[tx.id] = refundNote(tx, done, entries, fx);
      continue;
    }

    const info = categoryOf(tx);
    const { method, channel } = howPaid(tx, info);
    const query: SpendQuery = {
      amount: tx.amount,
      merchant: info.name ?? tx.merchant,
      category: info.category,
      region: REGION[tx.amount.currency],
      channel,
      applePayAccepted: method === "Apple Pay",
      date: tx.localDate,
    };
    // 带上这笔之前、同一周期已经用掉的额度
    const user: UserState = {
      cardIds: input.cardIds,
      enrolledCampaignIds: input.enrolledCampaignIds,
      usage: toUsage(totalsAt(entries, tx.localDate, fx)),
      excluded: input.excluded,
    };
    const option = evaluateCard(card, method, query, user, library, fx);
    // 核对账单时用户确认"这笔不返"的那几个活动（M5 第 5 小步）：按 0 算，已刷照样累计
    const dropped = new Set(
      tx.checked?.outcome === "accept" ? (tx.checked.dropped ?? []) : [],
    );
    const pending = tx.status === "pending";
    const keyOf = (line: RewardLine) =>
      usageKey(byId.get(line.campaignId)!, card.id);

    const rewards = option.rewards.filter((line) => !dropped.has(keyOf(line)));
    const made: Entry[] = option.rewards.map((line) => ({
      key: keyOf(line),
      date: tx.localDate,
      earned: dropped.has(keyOf(line))
        ? zero(line.amount.currency)
        : line.amount,
      spent: tx.amount,
      pending,
    }));
    // 参加着、适用、但这笔没返（没到门槛、额度用完、不能叠加）：不算返现，已刷照样累计（累计门槛要用）。
    // 没报名的活动不累计：报名之前刷的一般不算
    const joined = (line: RewardLine) =>
      line.needEnroll !== "需要" ||
      input.enrolledCampaignIds.includes(line.campaignId);
    for (const line of option.others)
      if (
        ["未达门槛", "已封顶", "不可叠加"].includes(line.status) &&
        joined(line)
      )
        made.push({
          key: keyOf(line),
          date: tx.localDate,
          earned: zero(line.amount.currency),
          spent: tx.amount,
          pending,
        });
    entries.push(...made);
    done.push({ tx, made, refunded: 0 });
    const expectedLines = rewards.map((line) => ({
      key: keyOf(line),
      amount: convert(line.amount, "CNY", fx),
    }));
    const expected: Money = {
      amount: expectedLines.reduce((sum, line) => sum + line.amount.amount, 0),
      currency: "CNY",
    };
    // 银行实际返了（工行返利短信，M5 第 2 小步）：说明换成"已返多少、和预计对不对得上"。
    // 项目主人定：进度照规则算，不按实际到账改，对不上的标红等核对
    // 核对过账单（M5 第 5 小步）：按账单上实际返的、用户确认的情况说，盖过短信的说明
    const base = {
      ...purchaseNote(rewards, option.others, info, joined),
      ...(tx.rebate ? rebateNote(expected, tx.rebate, fx) : {}),
    };
    perTxn[tx.id] = {
      ...base,
      ...(tx.checked ? checkedNote(tx.checked, expected, base, fx) : {}),
      counted: rewards.map(keyOf),
      expected,
      expectedLines,
    };
  }

  // 截至今天的进度：只显示参加着的活动（已报名、不用报名、要不要报名没写清楚的），
  // 不用报名的活动没刷过就不显示，免得一排空卡片
  const today = totalsAt(entries, input.today, fx);
  const spendCurrency = sorted[0]?.amount.currency ?? "AUD";
  const progress: CampaignProgress[] = [];
  const seen = new Set<string>();
  for (const cardId of input.cardIds) {
    const card = library.cards.find((c) => c.id === cardId);
    if (!card) continue;
    for (const { campaign } of campaignsForCard(
      card,
      library.campaigns,
      input.today,
    )) {
      const enrolled = input.enrolledCampaignIds.includes(campaign.id);
      if (campaign.needEnroll === "需要" && !enrolled) continue;
      const key = usageKey(campaign, card.id);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!enrolled && !entries.some((e) => e.key === key)) continue;
      progress.push(
        progressItem(campaign, card, key, today.get(key), spendCurrency, fx),
      );
    }
  }
  // 返得多的排前面（都换成人民币比）
  progress.sort(
    (a, b) =>
      convert(b.earned, "CNY", fx).amount - convert(a.earned, "CNY", fx).amount,
  );

  return { perTxn, usage: toUsage(today), progress };
}
