// 一家报价的格式：Agent 交给工具时、用户在页面上改价格时都按这个校验。
// 金额按"元"写（如 285），换成最小单位由代码做（lib/money.ts）。

import { z } from "zod";
import { CURRENCIES, minorPerMajor } from "../money";
import { MERCHANT_CATEGORIES } from "../recommend/types";
import type { PriceQuote } from "./types";

export const quoteInput = z.object({
  merchant: z
    .string()
    .min(1)
    .max(60)
    .describe("商户英文官方名称，如 JB Hi-Fi、Apple"),
  product: z
    .string()
    .min(1)
    .max(120)
    .describe("商品，写清型号和配置，如 MacBook Air 13 寸 M5 16GB/256GB"),
  amount: z
    .number()
    .positive()
    .max(1_000_000)
    .describe("标价，按元写，如 399 表示 399 澳元"),
  currency: z.enum(CURRENCIES).describe("币种，澳洲商家一般是 AUD"),
  category: z.enum(MERCHANT_CATEGORIES).optional(),
  channel: z.enum(["线下", "线上"]).describe("网上下单写线上，去店里买写线下"),
  applePayAccepted: z
    .boolean()
    .describe(
      "付款时能不能用 Apple Pay；去店里一般能，网上看商家，不确定写 false",
    ),
});

export type QuoteInput = z.infer<typeof quoteInput>;

export function toPriceQuote(input: QuoteInput): PriceQuote {
  return {
    merchant: input.merchant,
    product: input.product,
    price: {
      amount: Math.round(input.amount * minorPerMajor(input.currency)),
      currency: input.currency,
    },
    category: input.category,
    channel: input.channel,
    applePayAccepted: input.applePayAccepted,
  };
}
