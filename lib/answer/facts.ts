// 把规则引擎算出的结果整理成"资料清单"：一行一条事实，数字全部由代码算好、格式化好。
// 模型写解释时只能用这份清单里的数字；核对模型的回答时，也拿这份清单当标准。
// 模型出错或核对不过时，用 templateAnswer() 直接拿清单拼一段固定格式的回答兜底。

import { campaignsForCard } from "../card-library";
import { formatMoney } from "../money";
import { blockedBy, whySwitched } from "./view";
import type { Library } from "../recommend/engine";
import type {
  CardOption,
  Recommendation,
  RewardLine,
  UserState,
} from "../recommend/types";

// 没计入、但值得告诉用户的情况；"不适用"太多太杂，不放进来
const WORTH_TELLING: RewardLine["status"][] = [
  "已封顶",
  "未报名",
  "可能适用",
  "不可叠加",
  "未达门槛",
];

function cardName(library: Library, cardId: string): string {
  return library.cards.find((c) => c.id === cardId)?.name ?? cardId;
}

function rewardAmount(line: RewardLine): string {
  const own = formatMoney(line.amount);
  return line.amount.currency === "CNY"
    ? own
    : `${own}（约 ${formatMoney(line.amountCny)}）`;
}

function describeCounted(line: RewardLine): string {
  const parts = [`返 ${rewardAmount(line)}`, ...line.reasons];
  if (line.capRemaining)
    parts.push(`这笔之后本期额度还剩 ${formatMoney(line.capRemaining)}`);
  return `计入：${line.title}，${parts.join("；")}`;
}

function describeOther(
  line: RewardLine,
  option: CardOption,
  library: Library,
): string {
  const blocker =
    line.status === "未报名" ? blockedBy(line, option, library) : undefined;
  const reasons = blocker
    ? [
        ...line.reasons,
        `就算报名，也不能和"${blocker.title}"同时拿，这笔只算更划算的一个`,
      ]
    : line.reasons;
  return `没算进去：${line.title}（${line.status}）：${reasons.join("；")}`;
}

function describeOption(
  label: string,
  option: CardOption,
  library: Library,
): string[] {
  const lines = [
    `${label}：${cardName(library, option.cardId)}，用 ${option.method} 付，预计省 ${formatMoney(option.saving)}（人民币估算）`,
  ];
  for (const reward of option.rewards) lines.push(describeCounted(reward));
  for (const other of option.others)
    if (WORTH_TELLING.includes(other.status))
      lines.push(describeOther(other, option, library));
  if (option.fxFee && option.fxFee.amount > 0)
    lines.push(`货币转换费 ${formatMoney(option.fxFee)}，已经扣掉`);
  for (const warning of option.warnings) lines.push(`提醒：${warning}`);
  return lines;
}

// 用户的几张卡在这一天还有没有进行中的活动（过期的活动引擎不会算进来）
function hasActiveCampaigns(
  user: UserState,
  library: Library,
  date: string,
): boolean {
  return user.cardIds.some((id) => {
    const card = library.cards.find((c) => c.id === id);
    return card
      ? campaignsForCard(card, library.campaigns, date).length > 0
      : false;
  });
}

function enrollTipFact(rec: Recommendation, library: Library): string {
  const tip = rec.enrollTip!;
  const titles = tip.campaigns.map((c) => c.title).join("、");
  return `报名提示：报名${titles}后，用${cardName(library, tip.cardId)}能比现在的推荐多省 ${formatMoney(tip.extra)}`;
}

export function buildFacts(
  rec: Recommendation,
  user: UserState,
  library: Library,
): string[] {
  const q = rec.query;
  const facts = [
    `这笔消费：${formatMoney(q.amount)}，商户 ${q.merchant ?? "没说"}，类别 ${q.category ?? "不确定"}，在${q.region}，${q.channel}`,
  ];

  // 一分钱都省不了时，不再"推荐某张卡、第二选择某张卡"，免得读起来像推荐了个省 ¥0.00 的选择（B22）；
  // 有没报名的活动能拿时，报名提示照样给
  if (!rec.best || rec.best.saving.amount <= 0) {
    facts.push(
      hasActiveCampaigns(user, library, q.date)
        ? "这笔没有能拿的返现活动，刷哪张都省不了钱"
        : `你的几张卡在 ${q.date} 都没有进行中的活动（卡库里的活动都已结束），这笔刷哪张都没有返现`,
    );
    if (rec.enrollTip) facts.push(enrollTipFact(rec, library));
    facts.push(
      `汇率：${rec.fx.provider}，金额都是估算${rec.fx.isFallback ? "（这次用的是备用汇率）" : ""}`,
    );
    return facts;
  }
  facts.push(...describeOption("推荐", rec.best, library));
  if (rec.alternative)
    facts.push(...describeOption("第二选择", rec.alternative, library));
  // 第二名本来更划算、只是额度快用完：代码判断好原因，模型照着说（B26）
  const why = whySwitched(rec, library);
  if (why) facts.push(`为什么换了卡：${why}`);
  // 第三张及以后的卡只说一句，再加上"额度已用完"这类原因：用户常会问"为什么不是我常用的那张"（D06）
  for (const option of rec.options.slice(2)) {
    facts.push(
      `其他卡：${cardName(library, option.cardId)}，预计省 ${formatMoney(option.saving)}`,
    );
    for (const other of option.others)
      if (other.status === "已封顶")
        facts.push(describeOther(other, option, library));
  }
  if (rec.enrollTip) facts.push(enrollTipFact(rec, library));
  facts.push(
    `汇率：${rec.fx.provider}，金额都是估算${rec.fx.isFallback ? "（这次用的是备用汇率）" : ""}`,
  );
  return facts;
}

// 兜底回答：模型出错或数字核对不过时用。只拼清单里已有的内容，不新增任何数字
export function templateAnswer(rec: Recommendation, library: Library): string {
  const best = rec.best;
  if (!best || best.saving.amount <= 0) {
    // 和资料清单说法一致：活动都过期了要说清楚（B24）；有没报名的活动能拿，照样给报名提示
    const user = {
      cardIds: rec.options.map((o) => o.cardId),
      enrolledCampaignIds: [],
      usage: {},
    };
    const sentences = [
      hasActiveCampaigns(user, library, rec.query.date)
        ? "这笔没有能拿的返现活动，刷哪张卡都省不了钱。"
        : `你的几张卡在 ${rec.query.date} 都没有进行中的活动（卡库里的活动都已结束），这笔刷哪张都没有返现。`,
    ];
    if (rec.enrollTip) sentences.push(`${enrollTipFact(rec, library)}。`);
    return sentences.join("");
  }

  const sentences = [
    `推荐用${cardName(library, best.cardId)}，${best.method}付，这笔预计省 ${formatMoney(best.saving)}（估算）。`,
  ];
  if (best.rewards.length)
    sentences.push(
      `算进去的有：${best.rewards.map((r) => `${r.title} ${rewardAmount(r)}`).join("，")}。`,
    );
  const notes = [
    ...best.others
      .filter((o) => WORTH_TELLING.includes(o.status))
      .map(
        (o) => `${o.title}${o.reasons.at(-1) ? `：${o.reasons.at(-1)}` : ""}`,
      ),
    ...best.warnings,
  ];
  if (notes.length) sentences.push(`注意：${notes.join("；")}。`);
  if (rec.alternative)
    sentences.push(
      `第二选择是${cardName(library, rec.alternative.cardId)}，预计省 ${formatMoney(rec.alternative.saving)}。`,
    );
  return sentences.join("");
}
