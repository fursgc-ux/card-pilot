// 大模型"理解"这一步要交回的东西：意图 + 从原话里抽出的字段。
// 用 zod 写清楚格式，模型交回来先校验，格式不对就当失败处理，不让坏数据流进规则引擎。
// 金额让模型写成"主单位的数字"（58.5），换成最小单位（5850 分）由代码做：模型只负责听懂，不负责算。

import { z } from "zod";
import { CURRENCIES } from "../money";
import { MERCHANT_CATEGORIES } from "../recommend/types";

export const understandingSchema = z.object({
  intent: z
    .enum(["日常", "大额", "其他"])
    .describe(
      "日常：马上要付的小额消费；大额：金额较大或提前计划的消费（购物咨询也算）；其他：查进度、问规则、闲聊、超出范围的请求",
    ),
  // 第 6b 步（项目主人定）：联网比价按"用户问的是什么"启动，不按金额。
  // 问"怎么买最划算、在哪买最便宜"的，交给 Agent 自动去查；只问刷哪张卡的，走固定流程，又快又准
  shoppingAdvice: z
    .boolean()
    .describe(
      "用户是不是在做购物咨询：问怎么买最划算、在哪买最便宜、哪家便宜、有没有优惠，要查各家价格或优惠才能回答。不管金额大小。只问刷哪张卡、人已经在店里准备付款、已经付过的，写 false",
    ),
  pastTense: z
    .boolean()
    .describe(
      '用户的说法是不是"已经付了"（如"刚刚刷了"）；问"用哪张"的算 false',
    ),
  amount: z
    .number()
    .positive()
    .nullable()
    .describe("金额，按用户说的写主单位数字，如 58 或 12.5；没说就 null"),
  currency: z
    .enum(CURRENCIES)
    .nullable()
    .describe('币种；用户在澳洲说"刀""澳""块"都是 AUD；有金额但没说币种按 AUD'),
  merchant: z
    .string()
    .nullable()
    .describe(
      "收这笔钱的一方（店名、平台名、服务名），照用户的写法；只说了要买的商品或地名、没说付给谁，就 null",
    ),
  category: z
    .enum(MERCHANT_CATEGORIES)
    .nullable()
    .describe("商户类别，只能从清单里选最贴近的；判断不了就 null"),
  region: z
    .string()
    .nullable()
    .describe('消费所在国家，如"新西兰""日本"；没提到就 null'),
  channel: z
    .enum(["线下", "线上"])
    .nullable()
    .describe(
      "提到网上、官网、App、外卖平台是线上；日常消费没提到这些就是线下（用户正在店里）；大额消费没说在哪买就 null",
    ),
  applePayAccepted: z
    .boolean()
    .nullable()
    .describe(
      "能不能用 Apple Pay：用户明说了就照说的；没说时线下填 true、线上填 false；渠道说不清就 null",
    ),
  missing: z
    .array(z.string())
    .describe(
      '大额消费时，还缺哪些会影响推荐的关键信息，如"购买渠道"；不缺就空数组',
    ),
});

export type Understanding = z.infer<typeof understandingSchema>;
