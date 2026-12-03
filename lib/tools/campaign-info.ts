// 两个查卡库的工具：
// - 查额度进度（card_progress）：本月已返多少、还剩多少、离门槛还差多少；
// - 查活动规则（campaign_rules）：要不要报名、限哪些渠道和商户、能不能叠加、活动时间和来源。
// 事实全部由代码从卡库和用户记录里查出来（沿用 lib/qa/facts.ts），模型只负责讲成人话。
// 能不能叠加、要不要报名这类规则事实，由代码写明，不让模型自己补（B32、B34）。

import { z } from "zod";
import {
  buildCatalog,
  overviewFacts,
  pairFacts,
  progressFacts,
  ruleFacts,
  type CatalogEntry,
} from "../qa/facts";
import type { ToolContext, ToolOutput } from "./types";

export const campaignQueryInput = z.object({
  campaignIds: z
    .array(z.string())
    .max(6)
    .optional()
    .describe("要查的活动 id，从系统提示里的活动清单挑；不确定是哪个就不填"),
  cardIds: z
    .array(z.string())
    .max(6)
    .optional()
    .describe("要查的卡 id；只说了卡、没说具体活动时填"),
});

export type CampaignQueryInput = z.infer<typeof campaignQueryInput>;

export const CARD_PROGRESS_DESCRIPTION =
  "查用户某几个活动或某几张卡本期已经返了多少、还剩多少额度、离门槛还差多少。";
export const CAMPAIGN_RULES_DESCRIPTION =
  "查活动规则：要不要报名、去哪报名、限哪些渠道和商户、能不能和别的活动叠加、活动时间和来源。问到两个以上活动时会说明能不能同一笔一起拿。";

// 按 id 找活动；不认识的 id 告诉模型有哪些可选，让它自己改正（不报错中断）
function resolve(
  input: CampaignQueryInput,
  ctx: ToolContext,
): { entries: CatalogEntry[]; checks: string[] } {
  const catalog = buildCatalog(ctx.user, ctx.library, ctx.date);
  const checks: string[] = [];
  let entries = catalog.campaigns;

  if (input.campaignIds?.length) {
    const known = new Set(catalog.campaigns.map((e) => e.campaign.id));
    const unknown = input.campaignIds.filter((id) => !known.has(id));
    if (unknown.length)
      checks.push(
        `没有这些活动：${unknown.join("、")}。用户的卡现在能参加的活动 id：${[...known].join("、") || "（没有）"}`,
      );
    entries = catalog.campaigns.filter((e) =>
      input.campaignIds!.includes(e.campaign.id),
    );
  } else if (input.cardIds?.length) {
    const known = new Set(catalog.cards.map((c) => c.id));
    const unknown = input.cardIds.filter((id) => !known.has(id));
    if (unknown.length)
      checks.push(
        `用户没有这些卡：${unknown.join("、")}。用户的卡 id：${[...known].join("、")}`,
      );
    entries = catalog.campaigns.filter((e) =>
      e.cards.some((card) => input.cardIds!.includes(card.id)),
    );
  }
  return { entries, checks };
}

const sourcesOf = (entries: CatalogEntry[]) =>
  entries.flatMap((e) => {
    const where = e.campaign.source.url ?? e.campaign.source.appPath;
    return where ? [{ title: e.campaign.title, where }] : [];
  });

export function cardProgress(
  input: CampaignQueryInput,
  ctx: ToolContext,
): ToolOutput {
  const { entries, checks } = resolve(input, ctx);
  const facts = entries.length
    ? entries.flatMap((e) => progressFacts(e, ctx.user, ctx.fx))
    : ["这些卡现在没有进行中的活动"];
  return { facts, checks, sources: sourcesOf(entries) };
}

export function campaignRules(
  input: CampaignQueryInput,
  ctx: ToolContext,
): ToolOutput {
  const { entries, checks } = resolve(input, ctx);
  // 只说了卡、没说具体活动：每个活动一句总览，不把每条规则都倒出来。
  // 问了几个活动时，"能不能一起拿"的结论放最前面，细则在后
  const facts = input.campaignIds?.length
    ? [...pairFacts(entries), ...entries.flatMap((e) => ruleFacts(e, ctx.user))]
    : overviewFacts(entries, ctx.user);
  return { facts, checks, sources: sourcesOf(entries) };
}
