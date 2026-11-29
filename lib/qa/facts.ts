// "其他"类问题（查进度、问规则）的事实：全部由代码从卡库和用户记录里查出来、格式化好。
// 模型只负责从清单里挑"问的是哪个活动"，以及把这里查到的事实讲成人话；数字一个也不自己算。

import { campaignsForCard } from "../card-library";
import type { CampaignLevel, CampaignRecord, CardRecord } from "../card-schema";
import { campaignSummary } from "../campaign-text";
import { convert, type FxTable } from "../fx";
import { formatMoney, type Money } from "../money";
import { canStack, type Library } from "../recommend/engine";
import { usageKey } from "../recommend/reward";
import type { UserState } from "../recommend/types";

// ===== 清单：用户的卡、这些卡当天有效的活动，给模型挑 =====

export interface CatalogEntry {
  campaign: CampaignRecord;
  level: CampaignLevel;
  cards: CardRecord[]; // 用户的哪几张卡能参加
}

export interface Catalog {
  cards: CardRecord[];
  campaigns: CatalogEntry[];
}

export function buildCatalog(
  user: UserState,
  library: Library,
  date: string,
): Catalog {
  const cards = user.cardIds
    .map((id) => library.cards.find((c) => c.id === id))
    .filter((c): c is CardRecord => !!c);
  const byId = new Map<string, CatalogEntry>();
  for (const card of cards) {
    for (const { campaign, level } of campaignsForCard(
      card,
      library.campaigns,
      date,
    )) {
      const entry = byId.get(campaign.id) ?? { campaign, level, cards: [] };
      entry.cards.push(card);
      byId.set(campaign.id, entry);
    }
  }
  return { cards, campaigns: [...byId.values()] };
}

// 给模型看的清单文字：只有 id、名字和归属，不放金额，模型挑的时候不需要数字
export function catalogText(catalog: Catalog): string {
  const cards = catalog.cards.map(
    (c) => `- ${c.id}：${c.bank} ${c.name}（简称${c.short}）`,
  );
  const campaigns = catalog.campaigns.map(
    (e) =>
      `- ${e.campaign.id}：${e.campaign.title}（${e.cards.map((c) => c.short).join("、")}，${e.level}活动）`,
  );
  return `用户的卡：\n${cards.join("\n")}\n\n这些卡现在能参加的活动：\n${campaigns.join("\n") || "（没有进行中的活动）"}`;
}

// ===== 查进度 =====

const CURRENT: Record<string, string> = {
  周: "本周",
  月: "本月",
  季: "本季",
  年: "今年",
  活动期: "活动期内",
};
const PERIOD_OF_BASIS: Record<string, "月" | "季" | "活动期"> = {
  月累计: "月",
  季累计: "季",
  活动期累计: "活动期",
};

const cardNames = (entry: CatalogEntry) =>
  entry.cards.map((c) => c.name).join("、");

function enrollFact(c: CampaignRecord, user: UserState): string {
  if (c.needEnroll === "不需要") return "不用报名";
  if (c.needEnroll === "未确认") {
    const where = c.source.appPath ? `，可以在这里看：${c.source.appPath}` : "";
    return `要不要报名，官方说明没写清楚，建议在银行 App 里确认${where}`;
  }
  if (user.enrolledCampaignIds.includes(c.id)) return "需要报名，你已经报了";
  // 卡库里记了活动页面在 App 的哪里，就一起给出，"去哪报名"也有据可查
  return c.source.appPath
    ? `需要报名，你还没报；活动页面在：${c.source.appPath}`
    : "需要报名，你还没报";
}

function sameCurrency(
  money: Money | undefined,
  like: Money,
  fx: FxTable,
): Money {
  if (!money) return { amount: 0, currency: like.currency };
  return convert(money, like.currency, fx);
}

export function progressFacts(
  entry: CatalogEntry,
  user: UserState,
  fx: FxTable,
): string[] {
  const c = entry.campaign;
  const facts = [
    `${c.title}（${cardNames(entry)}）：${campaignSummary(c)}；${enrollFact(c, user)}`,
  ];

  // 按户算的活动几张卡共用一份额度；按卡算的每张卡各一份
  const holders = c.countBy === "卡" ? entry.cards : entry.cards.slice(0, 1);
  for (const card of holders) {
    const usage = user.usage[usageKey(c, card.id)];
    const who = c.countBy === "卡" ? `${card.name}：` : "";
    const caps = c.caps.filter((cap) => cap.per !== "笔");
    for (const cap of caps) {
      const used = sameCurrency(usage?.earned?.[cap.per], cap.amount, fx);
      const left = {
        amount: Math.max(0, cap.amount.amount - used.amount),
        currency: cap.amount.currency,
      };
      facts.push(
        `${who}${CURRENT[cap.per]}最多返 ${formatMoney(cap.amount)}，已返 ${formatMoney(used)}，` +
          (left.amount > 0 ? `还剩 ${formatMoney(left)}` : "额度已用完"),
      );
    }
    if (caps.length === 0)
      facts.push(
        `${who}没有${c.caps.length ? "总" : ""}上限，不存在用完的问题`,
      );

    const period = c.threshold ? PERIOD_OF_BASIS[c.threshold.basis] : undefined;
    if (c.threshold && period) {
      const spent = sameCurrency(
        usage?.spent?.[period],
        c.threshold.amount,
        fx,
      );
      const gap = c.threshold.amount.amount - spent.amount;
      facts.push(
        `${who}${CURRENT[period]}累计已刷 ${formatMoney(spent)}，门槛 ${formatMoney(c.threshold.amount)}，` +
          (gap > 0
            ? `还差 ${formatMoney({ amount: gap, currency: spent.currency })}`
            : c.kind === "超额返"
              ? "已经过了门槛，超出的部分在返"
              : "已经达到门槛"),
      );
    }
  }
  facts.push(`活动到 ${c.endDate} 结束`);
  return facts;
}

// ===== 问规则 =====

function channelText(c: CampaignRecord): string {
  const places = c.channels.filter((x) => x !== "Apple Pay");
  if (places.length === 0) return "必须用 Apple Pay 付，线上线下都行";
  const applePay = c.channels.includes("Apple Pay")
    ? "（用 Apple Pay 也算）"
    : "";
  return `限${places.join("、")}消费${applePay}`;
}

function merchantText(c: CampaignRecord): string {
  const include =
    c.merchants.include === "不限"
      ? "商户不限"
      : `只限：${[...c.merchants.include.categories, ...c.merchants.include.names].join("、")}`;
  return c.merchants.exclude.length
    ? `${include}；不包括：${c.merchants.exclude.join("、")}`
    : include;
}

function stackingText(c: CampaignRecord): string {
  if (c.exclusiveWith === "全部")
    return "不和其他活动叠加：条款写明不能自行认定同一笔交易可以叠加，同一笔只算返得最多的一条";
  if (c.exclusiveWith.length)
    return `条款写明不能和这些活动同一笔一起拿：${c.exclusiveWith.join("、")}`;
  return "条款没写不能叠加，可以和同一张卡的其他活动一起拿";
}

export function ruleFacts(entry: CatalogEntry, user: UserState): string[] {
  const c = entry.campaign;
  const source =
    c.source.type === "社区"
      ? `来源是社区公开报道，${c.source.verifiedAt} 核实，仅供参考`
      : `来源是银行官方，${c.source.verifiedAt} 核实`;
  return [
    `${c.title}（${cardNames(entry)}，${entry.level}活动）：${campaignSummary(c)}`,
    `${c.title}：${enrollFact(c, user)}`,
    `${c.title}：${channelText(c)}；${merchantText(c)}；地区：${c.region.join("、")}`,
    `${c.title}：${stackingText(c)}`,
    `${c.title}：活动时间 ${c.startDate} 到 ${c.endDate}；${source}`,
    ...(c.notes ? [`${c.title} 备注：${c.notes}`] : []),
  ];
}

// 问到两个以上活动时，两两说清能不能同一笔一起拿（只看有共同卡的）
export function pairFacts(entries: CatalogEntry[]): string[] {
  const facts: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [a, b] = [entries[i], entries[j]];
      if (!a.cards.some((card) => b.cards.includes(card))) continue;
      facts.push(
        canStack(a.campaign, b.campaign)
          ? `${a.campaign.title}和${b.campaign.title}：可以同一笔一起拿`
          : `${a.campaign.title}和${b.campaign.title}：不能同一笔一起拿，同一笔只算返得多的那一条`,
      );
    }
  }
  return facts;
}

// 只说了卡、没说具体活动时：列出这张卡的全部活动，各一句
export function overviewFacts(
  entries: CatalogEntry[],
  user: UserState,
): string[] {
  if (entries.length === 0) return ["这些卡现在没有进行中的活动"];
  return entries.map(
    (e) =>
      `${e.campaign.title}（${cardNames(e)}）：${campaignSummary(e.campaign)}；${enrollFact(e.campaign, user)}`,
  );
}

// ===== 固定回复：不需要查卡库的情况 =====

// CLAUDE.md 第 9 节"以后再做"
export const LATER = [
  "香港卡",
  "储蓄卡",
  "双标卡",
  "安卓",
  "原生 App",
  "定期自动搜索新活动",
  "用户共建商户数据",
  "办卡推荐",
  "积分里程估值",
  "购汇与汇款优化",
  "和本地卡一起比较",
  "替家里垫付和室友分账的记录",
  "附属卡用户",
];

export function outOfScopeReply(topic: string | null): string {
  const later =
    topic && LATER.find((item) => topic.includes(item) || item.includes(topic));
  const what = topic ? `"${topic}"` : "这个问题";
  return (
    `第一版还不支持${what}${later ? "，已经记在以后要做的计划里" : ""}。` +
    "Card Pilot 现在只帮你算国内信用卡在境外消费刷哪张最划算，也能查活动进度、问活动规则。"
  );
}

// 闲聊、要求改规则、编数字：不照做，说明能帮什么（不含任何数字，避免被当成事实）
export const GUIDE_REPLY =
  "我只按卡库里的活动和规则回答，不会改规则，也不会报卡库里没有的返现。你可以问我：某笔消费刷哪张卡、某个活动这个月还剩多少额度、要不要报名、几个活动能不能一起拿。";

// 模型出错或数字核对不过时的兜底：直接把查到的事实连成一段
export function templateQa(facts: string[]): string {
  return facts.slice(0, 6).join("；") + "。";
}
