// 把 Gemini 搜索后列出来的行，解析成报价和外部优惠（B42 后的两步比价，第二步的前半）。
// 格式见 prompt.ts：价格｜商家｜商品｜标价、优惠｜商家｜名称｜说明。
// 解析全由代码做，不再让模型调工具：对不上格式的行丢掉并记下来（评测时看丢了多少），不猜。
//
// 报价里模型不再判断的两项，由代码定：
// - 类别：商户在常见商户表里就按表；不在就用主 Agent 传来的类别；都没有算"购物"；
// - 付款方式：按网上下单、不用 Apple Pay 算（网页填卡）。网上能不能用 Apple Pay 各家不一样，
//   按保守的算，省的钱只会少算、不会多算。

import { lookupCategory } from "../merchant-categories";
import { CURRENCIES, minorPerMajor, type Currency } from "../money";
import type { MerchantCategory } from "../recommend/types";
import { MAX_MERCHANTS } from "./model";
import { MAX_DEALS } from "./prompt";
import { merchantKey } from "./sources";
import type { ExternalDeal, PriceQuote } from "./types";

export interface ParsedSearch {
  quotes: PriceQuote[];
  deals: ExternalDeal[];
  skipped: string[]; // 对不上格式的行（原样），评测时看
  extraMerchants: string[]; // 超过家数被丢掉的商家
}

// 币种：写了就按写的；只写 $ 或没写，按澳元（问的是澳洲商家）
const CURRENCY_HINTS: [RegExp, Currency][] = [
  [/US\$|USD|美元/i, "USD"],
  [/NZ\$|NZD|纽币/i, "NZD"],
  [/HK\$|HKD|港币/i, "HKD"],
  [/CNY|RMB|人民币|[¥￥]/i, "CNY"],
  [/JPY|日元/i, "JPY"],
  [/GBP|英镑|£/i, "GBP"],
  [/EUR|欧元|€/i, "EUR"],
];

export function parsePrice(
  text: string,
): { amount: number; currency: Currency } | null {
  const number = text.replace(/[,，]/g, "").match(/\d+(?:\.\d{1,2})?/);
  if (!number) return null;
  const major = Number(number[0]);
  if (!(major > 0) || major > 1_000_000) return null;
  const currency =
    CURRENCY_HINTS.find(([pattern]) => pattern.test(text))?.[1] ?? "AUD";
  if (!CURRENCIES.includes(currency)) return null;
  return {
    amount: Math.round(major * minorPerMajor(currency)),
    currency,
  };
}

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export function parseSearchText(
  text: string,
  fallbackCategory?: MerchantCategory,
): ParsedSearch {
  const result: ParsedSearch = {
    quotes: [],
    deals: [],
    skipped: [],
    extraMerchants: [],
  };
  const seen = new Set<string>();
  for (const rawLine of text.split("\n")) {
    // 去掉模型偶尔加的列表符号、序号、首尾竖线
    const line = rawLine
      .trim()
      .replace(/^([-*•]|\d+[.、)])\s*/, "")
      .replace(/^[｜|]|[｜|]$/g, "")
      .trim();
    if (!line || line === "没查到") continue;
    const fields = line.split(/[｜|]/).map((f) => f.trim());
    const [kind, merchant, second, third] = fields;
    if (kind === "价格" && fields.length >= 4 && merchant && second) {
      const price = parsePrice(third);
      if (!price) {
        result.skipped.push(rawLine.trim());
        continue;
      }
      const key = merchantKey(merchant);
      if (seen.has(key)) continue; // 同一家列了两次，以第一次为准
      if (seen.size >= MAX_MERCHANTS) {
        result.extraMerchants.push(merchant);
        continue;
      }
      seen.add(key);
      result.quotes.push({
        merchant: clip(merchant, 60),
        product: clip(second, 120),
        price,
        category:
          lookupCategory(merchant)?.category ?? fallbackCategory ?? "购物",
        channel: "线上",
        applePayAccepted: false,
      });
      continue;
    }
    if (kind === "优惠" && fields.length >= 4 && merchant && second && third) {
      if (result.deals.length < MAX_DEALS)
        result.deals.push({
          merchant: clip(merchant, 60),
          title: clip(second, 40),
          detail: clip(fields.slice(3).join("｜"), 120),
        });
      continue;
    }
    result.skipped.push(rawLine.trim());
  }
  return result;
}
