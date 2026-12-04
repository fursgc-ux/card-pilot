// 工具"算哪张卡最省"（recommend_card）：一笔消费用哪张卡、怎么付最省。
// 结账类问题的核心，要又快又确定：不调模型，同样的输入出同样的卡（设计评审第 4 条）。
// 常去商户快捷按钮、以后的 Siri 快捷指令，也直接调这里。

import { z } from "zod";
import { buildFacts } from "../answer/facts";
import { buildOpenPlan } from "../answer/open-plan";
import { answerText, toDailyAnswer, toPlanAnswer } from "../answer/view";
import { lookupCategory } from "../merchant-categories";
import { CURRENCIES, minorPerMajor, type Money } from "../money";
import { recommend } from "../recommend/engine";
import { MERCHANT_CATEGORIES } from "../recommend/types";
import { amountsSaid, channelSaid } from "../understand/ground";
import type { ToolContext, ToolOutput } from "./types";

export const recommendCardInput = z.object({
  merchant: z
    .string()
    .max(60)
    .optional()
    .describe("商户名，用户怎么说就怎么写，如 Coles、JB Hi-Fi；没说就不填"),
  amount: z
    .number()
    .positive()
    .max(1_000_000)
    .optional()
    .describe("金额，按元写（58 表示 58 澳元）；只填用户说过的数，没说就不填"),
  currency: z.enum(CURRENCIES).optional().describe("币种，在澳洲不说就是 AUD"),
  channel: z
    .enum(["线下", "线上"])
    .optional()
    .describe("在门店付写线下，网上付写线上；用户没说、也推断不出就不填"),
  applePayAccepted: z
    .boolean()
    .optional()
    .describe("能不能用 Apple Pay；用户说了才填，不填按门店能、网上不能算"),
  category: z
    .enum(MERCHANT_CATEGORIES)
    .optional()
    .describe("商户类别；常见商户以代码里的商户表为准，这里填了也会被纠正"),
  region: z.string().max(20).optional().describe("消费地区，不说就是澳大利亚"),
  planned: z
    .boolean()
    .optional()
    .describe(
      "提前计划的、金额较大的消费（手机、电脑、学费、机票）写 true，出方案卡",
    ),
});

export type RecommendCardInput = z.infer<typeof recommendCardInput>;

export const RECOMMEND_CARD_DESCRIPTION =
  "算一笔消费用用户的哪张卡、怎么付最省：返现、手续费、额度都由规则引擎算。缺金额或不知道门店还是网上付时，也会先给出门店、网上分别的首选，并说明还缺什么。";

const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1e-6;

export function recommendCard(
  input: RecommendCardInput,
  ctx: ToolContext,
): ToolOutput {
  const checks: string[] = [];

  // 校验一：金额必须是用户说过的数（B27：模型曾把提示词示例里的 A$600 当成用户的金额）
  let amount = input.amount ?? null;
  if (
    amount !== null &&
    !amountsSaid(ctx.userText).some((n) => sameNumber(n, amount!))
  ) {
    checks.push(`金额 ${amount} 不在用户说过的话里，当作没说`);
    amount = null;
  }

  // 校验二：在门店还是网上付，大额（planned）和没说金额的消费必须是用户说过的。
  // B44：用户只问"iPhone 17 Pro 刷哪张卡"，模型自己填了"线上"，卡片上只剩网上付的选项。
  // 日常小额消费（有金额、不是 planned）照提示词默认按门店付，回答里会说明
  let channel = input.channel;
  if (
    channel &&
    (input.planned || amount === null) &&
    !channelSaid(ctx.userText)
  ) {
    checks.push(
      `用户没说在门店还是网上付，"${channel}"当作没说，先给门店、网上两种方案`,
    );
    channel = undefined;
  }

  // 校验三：常见商户的类别以商户表为准
  const known = lookupCategory(input.merchant);
  if (known && input.category && known.category !== input.category)
    checks.push(
      `${input.merchant} 按常见商户表算作"${known.category}"，不是"${input.category}"`,
    );
  const category = known?.category ?? input.category;

  const currency = input.currency ?? "AUD";
  const money: Money | null =
    amount === null
      ? null
      : { amount: Math.round(amount * minorPerMajor(currency)), currency };
  const region = input.region ?? "澳大利亚";

  // 缺金额或渠道：不猜，先给门店、网上分别的首选（B29），说清缺什么
  if (!money || !channel) {
    const missing = [
      ...(money ? [] : ["这笔大概多少钱"]),
      ...(channel ? [] : ["在门店付还是网上付"]),
    ];
    const card = buildOpenPlan(
      {
        amount: money,
        currency,
        merchant: input.merchant,
        category,
        region,
        channel: channel ?? null,
        applePayAccepted: input.applePayAccepted ?? null,
        date: ctx.date,
      },
      missing,
      ctx.user,
      ctx.library,
      ctx.fx,
    );
    return {
      facts: [...answerText(card).split("\n"), `还缺：${missing.join("、")}`],
      checks,
      card,
      // 缺渠道时页面直接给两个按钮，点一下就补上
      ...(channel ? {} : { quickReplies: ["门店付", "网上付"] }),
    };
  }

  const rec = recommend(
    {
      amount: money,
      merchant: input.merchant,
      category,
      region,
      channel,
      // 用户没说时按渠道补默认：门店一般收 Apple Pay，网上一般不收（和 to-query.ts 一致）
      applePayAccepted: input.applePayAccepted ?? channel === "线下",
      date: ctx.date,
    },
    ctx.user,
    ctx.library,
    ctx.fx,
  );
  const card = input.planned
    ? toPlanAnswer(rec, ctx.library)
    : toDailyAnswer(rec, ctx.library);
  return {
    facts: buildFacts(rec, ctx.user, ctx.library),
    checks,
    // 省不了钱时日常卡是 null：页面只显示文字说明（B22）
    card,
  };
}
