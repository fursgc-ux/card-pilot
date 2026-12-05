// 工具清单：主 Agent（第 6 步重构第 3 小步）从这里拿；以后套 MCP 外壳也从这里拿。
// 名字用英文小写加下划线（模型和 MCP 都习惯这种写法），说明用中文。

export {
  CAMPAIGN_RULES_DESCRIPTION,
  CARD_PROGRESS_DESCRIPTION,
  campaignQueryInput,
  campaignRules,
  cardProgress,
} from "./campaign-info";
export {
  COMPARE_PRICES_DESCRIPTION,
  comparePrices,
  comparePricesInput,
  SKIPPED_COMPARE,
} from "./compare-prices";
export { shoppingAsked, whereToBuyAsked } from "./shopping";
export {
  claimFacts,
  prepareSpend,
  RECOMMEND_CARD_DESCRIPTION,
  recommendCard,
  recommendCardInput,
  type RecommendCardInput,
} from "./recommend-card";
export type {
  NotePaid,
  PaidRecord,
  ToolContext,
  ToolOutput,
} from "./types";

export const TOOL_NAMES = {
  recommendCard: "recommend_card",
  cardProgress: "card_progress",
  campaignRules: "campaign_rules",
  comparePrices: "compare_prices",
} as const;
