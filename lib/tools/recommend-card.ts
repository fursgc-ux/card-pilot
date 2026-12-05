// 工具"算哪张卡最省"（recommend_card）：一笔消费用哪张卡、怎么付最省。
// 结账类问题的核心，要又快又确定：不调模型，同样的输入出同样的卡（设计评审第 4 条）。
// 常去商户快捷按钮、以后的 Siri 快捷指令，也直接调这里。

import { z } from "zod";
import { buildFacts } from "../answer/facts";
import { buildOpenPlan } from "../answer/open-plan";
import { answerText, toDailyAnswer, toPlanAnswer } from "../answer/view";
import { lookupCategory } from "../merchant-categories";
import { CURRENCIES, formatMoney, minorPerMajor, type Money } from "../money";
import { recommend } from "../recommend/engine";
import { MERCHANT_CATEGORIES, type SpendQuery } from "../recommend/types";
import { amountsSaid, channelSaid, merchantSaid } from "../understand/ground";
import { shoppingAsked } from "./shopping";
import type { PaidRecord, ToolContext, ToolOutput } from "./types";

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
    .describe(
      "在门店付写线下，网上付写线上；只能在网上付的商户写线上；用户没说、也推断不出就不填",
    ),
  onlineOnly: z
    .boolean()
    .optional()
    .describe(
      "用户点名的这家商户只能在网上付、没有门店（交学费房租的缴费平台、网购平台、外卖平台）写 true；有门店的品牌、商场、电器店不写",
    ),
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
  paid: z
    .boolean()
    .optional()
    .describe('用户说的是已经付完的消费（"刚刚刷了""刚买了"）写 true'),
});

export type RecommendCardInput = z.infer<typeof recommendCardInput>;

export const RECOMMEND_CARD_DESCRIPTION =
  "算一笔消费用用户的哪张卡、怎么付最省：返现、手续费、额度都由规则引擎算。缺金额或不知道门店还是网上付时，也会先给出门店、网上分别的首选，并说明还缺什么。";

const sameNumber = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// 代码校验过的一笔消费：缺金额或渠道时 query 为 null（要先给方案、说清缺什么）
export interface PreparedSpend {
  checks: string[];
  money: Money | null;
  channel: "线下" | "线上" | undefined;
  category: RecommendCardInput["category"];
  currency: (typeof CURRENCIES)[number];
  region: string;
  query: SpendQuery | null;
}

// 校验模型交来的参数，整理成规则引擎要的一笔消费。评测脚本也用它拿到引擎的完整结果
export function prepareSpend(
  input: RecommendCardInput,
  ctx: ToolContext,
): PreparedSpend {
  const checks: string[] = [];

  // 校验一：金额必须是用户说过的数（B27：模型曾把提示词示例里的 A$600 当成用户的金额）。
  // 校验一、二里"是不是用户说的"这几项，拿不到用户原话时（MCP 调用方没给）跳过，照参数算
  const said = !ctx.inputUnverified;
  let amount = input.amount ?? null;
  if (
    said &&
    amount !== null &&
    !amountsSaid(ctx.userText).some((n) => sameNumber(n, amount!))
  ) {
    checks.push(`金额 ${amount} 不在用户说过的话里，当作没说`);
    amount = null;
  }

  // 校验二：在门店还是网上付。
  // - 只能在网上付的商户，直接按网上付，不再问用户（B53：Flywire 交房租，反过来问"门店付还是网上付"）。
  //   商户表里有的以表为准；表里没有的，用户点名了这家、模型也说它只能网上付，才照用；
  // - 其余大额（planned）和没说金额的消费，渠道必须是用户说过的。
  //   B44：用户只问"iPhone 17 Pro 刷哪张卡"，模型自己填了"线上"，卡片上只剩网上付的选项；
  // - 日常小额消费（有金额、不是 planned）没说在哪付，按门店付算（用户多半正站在收银台前），
  //   告诉模型在回答里说一句。原来只写在提示词里，模型偶尔不填，就给了两个按钮、没给结论（B55）
  const known = lookupCategory(input.merchant);
  const onlineOnly = known
    ? known.onlineOnly
    : !!input.onlineOnly &&
      (!said || merchantSaid(input.merchant, ctx.userText));
  let channel = input.channel;
  if (onlineOnly) {
    if (channel !== "线上")
      checks.push(`${input.merchant} 只能在网上付，按网上付算`);
    channel = "线上";
  } else if (
    said &&
    channel &&
    (input.planned || amount === null) &&
    !channelSaid(ctx.userText)
  ) {
    checks.push(
      `用户没说在门店还是网上付，"${channel}"当作没说，先给门店、网上两种方案`,
    );
    channel = undefined;
  } else if (!channel && amount !== null && !input.planned) {
    checks.push(
      '用户没说在哪付，日常消费按门店付算，回答里说一句"按门店付算的"',
    );
    channel = "线下";
  }

  // 校验三：常见商户的类别以商户表为准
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
  const query: SpendQuery | null =
    money && channel
      ? {
          amount: money,
          merchant: input.merchant,
          category,
          region,
          channel,
          // 用户没说时按渠道补默认：门店一般收 Apple Pay，网上一般不收（和 to-query.ts 一致）
          applePayAccepted: input.applePayAccepted ?? channel === "线下",
          date: ctx.date,
        }
      : null;
  return { checks, money, channel, category, currency, region, query };
}

const PAID_NOTE =
  "用户已经付过了：不要再推荐刷哪张卡，可以说下次付款前先问";

// 今天已经有这笔记录了
function paidFacts(hit: PaidRecord, ctx: ToolContext): string[] {
  const amount = formatMoney(hit.amount);
  if (hit.waiting)
    return [
      `这笔 ${amount} 用户之前在对话里说过，已经记下了，还在等 Apple Pay 或银行短信对上（最多等 48 小时），还没算进活动进度`,
      PAID_NOTE,
    ];
  const card = ctx.library.cards.find((c) => c.id === hit.cardId);
  return [
    `这笔 ${amount} 已经${hit.auto ? "自动" : ""}记上了（${card?.name ?? "还没选是哪张卡"}，${hit.merchant}）`,
    ...(hit.cashback ? [`这笔的返现：${hit.cashback}`] : []),
    ...(hit.quota ?? []),
    "返现和进度在交易页能看到",
    PAID_NOTE,
  ];
}

// 今天没找到这笔、替用户记下之后，按记没记上说
export function claimFacts(
  result: "noted" | "already" | "failed",
  claim: NonNullable<ToolOutput["paidClaim"]>,
): string[] {
  const amount = formatMoney(claim.amount);
  if (result === "already")
    return [
      `这笔 ${amount} 今天已经记下过了，还在等 Apple Pay 或银行短信对上`,
      PAID_NOTE,
    ];
  if (result === "failed")
    return [
      `今天没看到这笔 ${amount} 的记账，也没能替用户记下来`,
      "可以到交易页手动补录这笔",
      PAID_NOTE,
    ];
  return [
    `今天没看到这笔 ${amount} 的自动记账（快捷指令可能没触发，或者银行短信还没到）`,
    `已经替用户记下了这笔${claim.merchant ? `（${claim.merchant}）` : ""}：48 小时内等 Apple Pay 或银行短信对上，对上了就合成一笔`,
    '48 小时还没对上，交易页会出现一笔"待匹配"，到时选一下是哪张卡、确认，或者删掉',
    "这笔还没算进活动进度：对上了或用户确认了再算",
    PAID_NOTE,
  ];
}

export function recommendCard(
  input: RecommendCardInput,
  ctx: ToolContext,
): ToolOutput {
  const { checks, money, channel, category, currency, region, query } =
    prepareSpend(input, ctx);

  // 时态（PRD F2，M4 第 5 小步接上真实记录）：用户说已经付了——
  // - 今天有同币种、同金额的记录：就是那一笔，说已经记上了、这笔返多少、额度还剩多少，不再推荐刷哪张；
  // - 今天没有：交给对话层替用户记下（paidClaim），等 Apple Pay 或短信对上；
  // - 没接交易存储（MCP、评测没给）：照旧当成付款前在问
  if (input.paid && money) {
    const hit = ctx.paidToday?.find(
      (r) =>
        r.amount.currency === money.currency && r.amount.amount === money.amount,
    );
    if (hit) return { facts: paidFacts(hit, ctx), checks, card: null };
    if (ctx.notePaid)
      return {
        facts: [],
        checks,
        card: null,
        paidClaim: {
          amount: money,
          ...(input.merchant ? { merchant: input.merchant } : {}),
        },
      };
  }

  // 缺金额或渠道：不猜，先给门店、网上分别的首选（B29），说清缺什么。
  // 购物咨询（问在哪买，B51）：价格由联网比价去查，不再问用户多少钱，方案卡和第 6b 步一样只列每种付法的首选
  if (!query) {
    const shopping = shoppingAsked(ctx);
    const missing = [
      ...(money || shopping ? [] : ["这笔大概多少钱"]),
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
        agent: shopping,
      },
      missing,
      ctx.user,
      ctx.library,
      ctx.fx,
    );
    return {
      facts: [
        ...answerText(card).split("\n"),
        ...(missing.length ? [`还缺：${missing.join("、")}`] : []),
      ],
      checks,
      card,
      // 缺渠道时页面直接给两个按钮，点一下就补上
      ...(channel ? {} : { quickReplies: ["门店付", "网上付"] }),
    };
  }

  const rec = recommend(query, ctx.user, ctx.library, ctx.fx);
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
