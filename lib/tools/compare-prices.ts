// 工具"联网比价"（compare_prices）：包一层现有的比价子 Agent（lib/agent/，Gemini 加 Google 搜索）。
// 比价参考 Gemini 联网查到的方案，选哪张卡由规则引擎决定（PRD 1.5）。
// 子 Agent 有自己的模型和上下文：几千字的搜索结果留在它那边，主对话只拿到整理好的比价卡和几行事实。
// 要跑半分钟到一两分钟（B42 后让它查完再给结果），过程中用 onProgress 报进度；出错、超时不影响主对话，照实告诉模型"没查到"。

import { z } from "zod";
import { MERCHANT_CATEGORIES } from "../recommend/types";
import { runAgent, type AgentDeps } from "../agent/run";
import type { ComparisonRow } from "../agent/types";
import { formatMoney } from "../money";
import { shoppingAsked } from "./shopping";
import type { ToolContext, ToolOutput } from "./types";

export const comparePricesInput = z.object({
  request: z
    .string()
    .min(1)
    .max(300)
    .describe(
      "要比价的东西，用用户的原话写清商品和型号，有点名的商家也写上，如：AirPods Pro 3，JB Hi-Fi 网上买",
    ),
  category: z
    .enum(MERCHANT_CATEGORIES)
    .optional()
    .describe(
      "商品类别，如 AirPods 是电子产品；查到的商家不在常见商户表里时按它算",
    ),
});

export type ComparePricesInput = z.infer<typeof comparePricesInput>;

export const COMPARE_PRICES_DESCRIPTION =
  '用户问在哪买、怎么买最划算时，联网查几家商户的标价和外部优惠（教育优惠、以旧换新等），再用规则引擎算每家用哪张卡、到手多少钱。要半分钟到一两分钟；网上的价格都要标"需核实"。';

function rowFact(row: ComparisonRow, compared: boolean): string {
  const where = row.userPrice
    ? "价格是用户填的"
    : row.sources.length
      ? `价格来自 ${row.sources.join("、")}，需核实`
      : "没找到这家的网页出处，没参与比较";
  const how = row.bestCard
    ? `，最省用${row.bestCard.card}（${row.quote.channel === "线下" ? "门店付" : "网上付"}，${row.bestCard.method}），省 ${formatMoney(row.bestCard.saving)}`
    : "";
  return `${compared ? "比价" : "未比较"}：${row.merchant} ${row.product} 标价 ${formatMoney(row.price)}，到手约 ${formatMoney(row.netCost)}${how}；${where}`;
}

// 没问在哪买：不联网，告诉模型照刷卡方案回答；页面不画比价卡
export const SKIPPED_COMPARE: ToolOutput = {
  facts: [
    "用户没问在哪买、哪家便宜，这次没有联网比价：照刷卡方案回答，不要提比价",
  ],
  checks: ["用户只问了刷哪张卡，没问在哪买、哪家便宜，没有联网比价"],
  card: null,
  skipped: true,
};

export async function comparePrices(
  input: ComparePricesInput,
  ctx: ToolContext,
  onProgress?: (text: string) => void,
  deps: AgentDeps = {},
): Promise<ToolOutput> {
  if (!shoppingAsked(ctx)) return SKIPPED_COMPARE;
  const run = await runAgent(
    input.request,
    ctx,
    { onProgress },
    { category: input.category, ...deps },
  );
  if (!run.ok)
    return {
      facts: [
        // 不再带 6b 时给页面写的那句"先按上面的方案刷卡"：对话里上面不一定有方案卡（S2 第二次试跑）
        run.reason === "红线"
          ? `联网比价没有做：${run.reply}`
          : `联网比价这次没查到价格（${run.reason}，用了 ${Math.round(run.ms / 1000)} 秒）`,
      ],
      checks: [],
      card: null,
    };
  const a = run.answer;
  return {
    facts: [
      ...a.rows.map((row) => rowFact(row, true)),
      ...a.unsourced.map((row) => rowFact(row, false)),
      ...a.deals.map(
        (d) => `外部优惠（需核实）：${d.merchant} ${d.title}：${d.detail}`,
      ),
      `比价子 Agent 的结论：${a.text}`,
      a.fxNote,
    ],
    checks: [],
    card: a,
  };
}
