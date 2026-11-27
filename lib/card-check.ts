// 卡库体检：在 zod 逐条检查格式之外，再查跨文件的关联和时效。
// 纯函数，只读数据不改数据；命令行脚本 scripts/check-cards.ts 负责读文件和打印结果。

import { campaignsForCard } from "./card-library";
import { campaignsFileSchema, cardsFileSchema } from "./card-schema";
import type { CampaignRecord, CardRecord } from "./card-schema";
import { daysBetween } from "./dates";

const STALE_DAYS = 14; // 超过 14 天没核实，降低可信度（PRD 第 6 节）
const ENDING_SOON_DAYS = 14;

export interface CheckReport {
  errors: string[]; // 必须改：不改的话数据进不了推荐
  warnings: string[]; // 该处理：数据能用，但可能不准或已经没用
  pending: string[]; // 待确认：条款没写清楚、填了"未确认"的字段
  community: string[]; // 社区来源：演示版允许入库，界面标"仅供参考"，有官方来源后替换
  perCard: { name: string; active: string[] }[]; // 每张卡今天能参加的活动
  counts: { cards: number; campaigns: number };
}

function zodIssues(
  file: string,
  issues: { path: PropertyKey[]; message: string }[],
) {
  return issues.map(
    (i) =>
      `${file} ${i.path.map(String).join(".") || "（整个文件）"}：${i.message}`,
  );
}

export function checkLibrary(
  cardsRaw: unknown,
  campaignsRaw: unknown,
  today: string,
): CheckReport {
  const report: CheckReport = {
    errors: [],
    warnings: [],
    pending: [],
    community: [],
    perCard: [],
    counts: { cards: 0, campaigns: 0 },
  };

  // 第一关：格式。任何一个文件不合格，后面的关联检查就没法做，直接返回
  const cardsResult = cardsFileSchema.safeParse(cardsRaw);
  const campaignsResult = campaignsFileSchema.safeParse(campaignsRaw);
  if (!cardsResult.success)
    report.errors.push(...zodIssues("cards.json", cardsResult.error.issues));
  if (!campaignsResult.success)
    report.errors.push(
      ...zodIssues("campaigns.json", campaignsResult.error.issues),
    );
  if (!cardsResult.success || !campaignsResult.success) return report;

  const cards = cardsResult.data;
  const campaigns = campaignsResult.data;
  report.counts = { cards: cards.length, campaigns: campaigns.length };

  checkReferences(cards, campaigns, report);
  checkFreshness(cards, campaigns, today, report);
  collectPending(cards, campaigns, report);

  report.perCard = cards.map((card) => ({
    name: card.name,
    active: campaignsForCard(card, campaigns, today).map(
      ({ campaign, level }) => `[${level}] ${campaign.title}`,
    ),
  }));
  return report;
}

// 第二关：关联。活动里写的卡 id、不能同享的活动 id，必须真的存在
function checkReferences(
  cards: CardRecord[],
  campaigns: CampaignRecord[],
  report: CheckReport,
) {
  const cardIds = new Set(cards.map((c) => c.id));
  const banks = new Set(cards.map((c) => c.bank));
  const campaignIds = new Set(campaigns.map((c) => c.id));

  for (const c of campaigns) {
    const scope = c.scope;
    const referenced =
      scope.level === "卡" ? scope.cardIds : scope.excludeCardIds;
    for (const id of referenced) {
      if (!cardIds.has(id))
        report.errors.push(`活动 ${c.id}：写的卡 ${id} 在 cards.json 里不存在`);
    }
    if (scope.level === "银行" && !banks.has(scope.bank)) {
      report.warnings.push(
        `活动 ${c.id}：卡库里没有${scope.bank}的卡，这条银行活动暂时用不上`,
      );
    }
    for (const id of c.exclusiveWith === "全部" ? [] : c.exclusiveWith) {
      if (!campaignIds.has(id))
        report.errors.push(`活动 ${c.id}：不能同享的活动 ${id} 不存在`);
    }
  }
}

// 第三关：时效。过期、快到期、太久没核实、来源只是社区
function checkFreshness(
  cards: CardRecord[],
  campaigns: CampaignRecord[],
  today: string,
  report: CheckReport,
) {
  const checkSource = (label: string, source: CardRecord["source"]) => {
    const age = daysBetween(source.verifiedAt, today);
    if (age < 0)
      report.errors.push(`${label}：核实日期 ${source.verifiedAt} 晚于今天`);
    else if (age > STALE_DAYS)
      report.warnings.push(`${label}：已经 ${age} 天没核实，可信度降低`);
    if (source.type === "社区") report.community.push(label);
  };

  for (const card of cards) checkSource(`卡 ${card.id}`, card.source);

  for (const c of campaigns) {
    checkSource(`活动 ${c.id}`, c.source);
    if (c.endDate < today) {
      report.warnings.push(
        `活动 ${c.id}：${c.endDate} 已结束，不参与推荐，可以删掉`,
      );
    } else if (c.startDate > today) {
      report.warnings.push(`活动 ${c.id}：${c.startDate} 才开始，到时自动生效`);
    } else {
      const left = daysBetween(today, c.endDate);
      if (left <= ENDING_SOON_DAYS) {
        report.warnings.push(
          `活动 ${c.id}：还有 ${left} 天结束，记得查有没有续期`,
        );
      }
    }
  }
}

// 待确认：填了"未确认"的字段，等项目主人在 App 里看
function collectPending(
  cards: CardRecord[],
  campaigns: CampaignRecord[],
  report: CheckReport,
) {
  for (const card of cards) {
    if (card.billing.mode === "未确认")
      report.pending.push(`卡 ${card.id}：入账方式`);
    if (card.fxFeeRate === "未确认")
      report.pending.push(`卡 ${card.id}：货币转换费`);
  }
  for (const c of campaigns) {
    if (c.needEnroll === "未确认")
      report.pending.push(`活动 ${c.id}：要不要报名`);
  }
}
