// 规则引擎的结果 → 页面上的结论卡（DailyAnswer）。全部由代码生成，数字不经过模型，
// 所以理解、计算一完成就能先显示，不用等模型写解释（第 5 步选型 B）。

import { currencyName, formatMoney } from "../money";
import { canStack, type Library } from "../recommend/engine";
import type {
  CardOption,
  Recommendation,
  RewardLine,
} from "../recommend/types";
import type { Answer, BigPurchaseAnswer, DailyAnswer } from "../types";

const MAX_NOTES = 3; // 卡片上的提醒最多 3 条，再多就成了堆砌（项目主人反馈）

function cardOf(library: Library, cardId: string) {
  return library.cards.find((c) => c.id === cardId);
}

// 没报名的活动，和已经算进这笔的哪一个不能同时拿（中行的活动写明都不叠加）。
// 第 6b 步试用发现：只写"要先报名"，模型就说成"先报名才能叠加"（B34）
export function blockedBy(
  line: RewardLine,
  option: CardOption,
  library: Library,
): RewardLine | undefined {
  const campaign = library.campaigns.find((c) => c.id === line.campaignId);
  if (!campaign) return undefined;
  return option.rewards.find((counted) => {
    const other = library.campaigns.find((c) => c.id === counted.campaignId);
    return other ? !canStack(campaign, other) : false;
  });
}

// 要提醒用户的事：没报名、额度用完、商户可能不在范围、报名要求没确认、按"已报名"算的、入账方式没确认
function notesFor(option: CardOption, library: Library): string[] {
  const notes: string[] = [];
  for (const line of option.rewards) {
    if (line.needEnroll === "未确认")
      notes.push(`"${line.title}"要不要报名还没确认，建议先在 App 里看一眼`);
  }
  // 要报名的活动算进来了，是因为用户在卡包里标了"已报名"；照实说清楚（M6 模拟演示：
  // 能讲明白推荐理由的人，付款前还是卡在"我到底报没报"，项目主人定 2026-12-12 先加这一行）
  const enrolled = option.rewards.filter((line) => line.needEnroll === "需要");
  if (enrolled.length)
    notes.push(
      `算进了你在卡包里标为"已报名"的${enrolled.map((l) => `"${l.title}"`).join("、")}；拿不准就先在银行 App 确认一下`,
    );
  for (const line of option.others) {
    if (line.status === "未报名") {
      const blocker = blockedBy(line, option, library);
      notes.push(
        blocker
          ? `"${line.title}"没报名；它和"${blocker.title}"不能同时拿，这笔报了也只算更划算的一个`
          : `"${line.title}"要先报名，没算进这笔`,
      );
    }
    if (line.status === "已封顶") notes.push(`"${line.title}"本期额度已用完`);
    if (line.status === "可能适用")
      notes.push(`"${line.title}"可能适用：${line.reasons[0]}`);
  }
  notes.push(...option.warnings);
  return notes;
}

// 别的卡本来更划算、只是被额度截住了：由代码判断并写出原因，不让模型自己从数字里推（B26）。
// "本来更划算"的标准：把被每周、每月额度截掉的部分加回去，那张卡会超过第一名。
export function whySwitched(
  rec: Recommendation,
  library: Library,
): string | null {
  const best = rec.best;
  if (!best) return null;
  // 不只看第二名：D06 里中行 3% 封顶后只剩 1%，和建行 1% 打平，第二名排成了建行，
  // 原来只看第二名就漏掉了"中行平时更划算"这个原因，解释写不写全凭模型（第 6b 步评测）
  for (const other of rec.options) {
    if (other === best) continue;
    const why = switchedFrom(other, best, library);
    if (why) return why;
  }
  return null;
}

function switchedFrom(
  other: CardOption,
  best: CardOption,
  library: Library,
): string | null {
  const capped = [...other.rewards, ...other.others].filter(
    (line) =>
      line.uncappedCny && (line.status === "计入" || line.status === "已封顶"),
  );
  if (capped.length === 0) return null;
  const lost = capped.reduce(
    (sum, line) => sum + line.uncappedCny!.amount - line.amountCny.amount,
    0,
  );
  if (other.saving.amount + lost <= best.saving.amount) return null;
  const name = cardOf(library, other.cardId)?.name ?? other.cardId;
  const reasons = capped.map((line) =>
    line.status === "已封顶"
      ? `"${line.title}"本期额度已用完`
      : `"${line.title}"${line.reasons.find((r) => r.includes("只剩")) ?? "额度快用完了"}`,
  );
  return `${name}平时更划算，但${reasons.join("、")}，所以这笔换了一张`;
}

// 省不了钱时返回 null：页面不画"推荐某张卡"的卡片，只显示文字说明（B22）
export function toDailyAnswer(
  rec: Recommendation,
  library: Library,
): DailyAnswer | null {
  const best = rec.best;
  if (!best || best.saving.amount <= 0) return null;
  const card = cardOf(library, best.cardId);
  if (!card) return null;

  const notes = notesFor(best, library);
  if (rec.enrollTip) {
    const titles = rec.enrollTip.campaigns
      .map((c) => `"${c.title}"`)
      .join("、");
    const tipCard =
      cardOf(library, rec.enrollTip.cardId)?.name ?? rec.enrollTip.cardId;
    notes.unshift(
      `报名${titles}后，用${tipCard}能多省 ${formatMoney(rec.enrollTip.extra)}`,
    );
  }
  // "为什么不是平时那张"最先说：用户最可能疑惑的就是这个
  const why = whySwitched(rec, library);
  if (why) notes.unshift(why);

  const second = rec.alternative;
  const secondCard = second ? cardOf(library, second.cardId) : undefined;

  return {
    kind: "daily",
    merchant: rec.query.merchant ?? "这笔消费",
    merchantCategory: rec.query.category ?? null,
    spend: rec.query.amount,
    cardId: card.id,
    card: card.name,
    network: card.network,
    paymentMethod: best.method,
    expectedSaving: best.saving,
    savingNote: best.rewards.map((line) => line.title).join(" + "),
    quotaLines: best.rewards
      .filter((line) => line.capRemaining)
      .map(
        (line) =>
          `${line.title}：这笔之后本期还剩 ${formatMoney(line.capRemaining!)}`,
      ),
    notes: notes.slice(0, MAX_NOTES),
    fxNote: `${rec.fx.provider}估算${rec.fx.isFallback ? "（这次用的是备用汇率）" : ""}`,
    alternative:
      second && secondCard
        ? {
            cardId: secondCard.id,
            card: secondCard.name,
            network: secondCard.network,
            paymentMethod: second.method,
            expectedSaving: second.saving,
            reason: `比推荐少省 ${formatMoney({ amount: best.saving.amount - second.saving.amount, currency: "CNY" })}`,
          }
        : null,
  };
}

// 结论卡上用户实际看到的文字，评测时连同解释一起交给裁判：
// 解释不再重复卡片内容，只看解释会把"卡片上写了"误判成"没讲到"
export function cardText(card: DailyAnswer): string {
  const lines = [
    `用${card.card}，${card.paymentMethod}，预计优惠约 ${formatMoney(card.expectedSaving)}（${card.savingNote}）`,
    ...card.quotaLines,
    ...card.notes.map((note) => `提醒：${note}`),
    card.fxNote,
  ];
  if (card.alternative)
    lines.push(
      `备选：${card.alternative.card}，${card.alternative.paymentMethod}，预计优惠约 ${formatMoney(card.alternative.expectedSaving)}，${card.alternative.reason}`,
    );
  return lines.join("\n");
}

// 大额、提前计划的消费 → 方案卡：建议用哪张卡、为什么，加一份下单前清单（第 5 步选型 A）。
// 清单里的检查项是固定的（PRD F2 大额三项检查的前两项；第三项外部比价要联网，第 6 步做）
export function toPlanAnswer(
  rec: Recommendation,
  library: Library,
): BigPurchaseAnswer {
  const q = rec.query;
  const best = rec.best && rec.best.saving.amount > 0 ? rec.best : null;
  const cardName = (id: string) => cardOf(library, id)?.name ?? id;
  const cardBenefits: BigPurchaseAnswer["cardBenefits"] = [];
  const plan: string[] = [];

  if (best) {
    const parts = best.rewards.map((line) => line.title).join(" + ");
    const quota = best.rewards
      .filter((line) => line.capRemaining)
      .map(
        (line) =>
          `${line.title}这笔之后本期还剩 ${formatMoney(line.capRemaining!)}`,
      );
    cardBenefits.push({
      title: `建议用${cardName(best.cardId)}，${best.method}`,
      detail: [`预计省 ${formatMoney(best.saving)}（${parts}）`, ...quota].join(
        "；",
      ),
    });
    const why = whySwitched(rec, library);
    if (why) cardBenefits.push({ title: "为什么不是平时那张", detail: why });
    if (rec.alternative && rec.alternative.saving.amount > 0)
      cardBenefits.push({
        title: `第二选择：${cardName(rec.alternative.cardId)}，${rec.alternative.method}`,
        detail: `预计省 ${formatMoney(rec.alternative.saving)}`,
      });
  } else {
    cardBenefits.push({
      title: "这笔没有能拿的返现活动",
      detail: "刷哪张卡都省不了钱，下面的检查照样值得做",
    });
  }

  // 下单前清单：先报名，再确认，付款时两项检查，最后怎么付
  if (rec.enrollTip) {
    const titles = rec.enrollTip.campaigns
      .map((c) => `"${c.title}"`)
      .join("、");
    plan.push(
      `先报名${titles}：报名后用${cardName(rec.enrollTip.cardId)}能比现在多省 ${formatMoney(rec.enrollTip.extra)}`,
    );
  }
  for (const line of best?.rewards ?? []) {
    if (line.needEnroll === "未确认")
      plan.push(`下单前在银行 App 确认"${line.title}"要不要报名`);
  }
  const local = currencyName(q.amount.currency);
  plan.push(
    `付款时如果让你选人民币还是${local}结算，选${local}：选人民币通常要多付一笔换汇差价`,
  );
  plan.push("看一下有没有刷卡附加费（surcharge），有的话算进成本再决定");
  if (best) plan.push(`用${cardName(best.cardId)}，${best.method}付款`);
  for (const warning of best?.warnings ?? []) plan.push(`注意：${warning}`);

  return {
    kind: "big_purchase",
    title: `这笔 ${formatMoney(q.amount)} 的省钱方案`,
    subtitle: [
      q.merchant,
      q.category,
      q.channel === "线上" ? "网上付" : "门店付",
    ]
      .filter(Boolean)
      .join(" · "),
    cardBenefits,
    externalDeals: [],
    plan,
  };
}

// 方案卡上用户实际看到的文字，评测时交给裁判
export function planText(plan: BigPurchaseAnswer): string {
  return [
    plan.title,
    ...plan.cardBenefits.map((item) => `${item.title}：${item.detail}`),
    '外部优惠：想比各家价格、查教育优惠，可以问"在哪买最便宜"',
    ...plan.plan.map((step, i) => `${i + 1}. ${step}`),
  ].join("\n");
}

export function answerText(answer: Answer): string {
  return answer.kind === "daily" ? cardText(answer) : planText(answer);
}
