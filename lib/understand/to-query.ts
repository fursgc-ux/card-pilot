// 把模型交回的"理解"换成规则引擎要的输入。补默认值、换单位都在这里用代码做，不交给模型。

import { minorPerMajor, type Money } from "../money";
import type { SpendQuery } from "../recommend/types";
import type { Understanding } from "./schema";

export interface RecentAutoLog {
  cardId: string;
  amount: Money;
  minutesAgo: number;
}

// 时态歧义（PRD F2）：用户说"刚刚刷了"，而且 10 分钟内有同币种同金额的自动记账，才算已付款；
// 否则一律按"付款前询问"处理，照常推荐
export function resolveTense(
  understanding: Understanding,
  recent: RecentAutoLog | undefined,
): "付款前" | "已付款" {
  if (!understanding.pastTense || !recent || recent.minutesAgo > 10)
    return "付款前";
  const money = toMoney(understanding);
  const same =
    money &&
    money.currency === recent.amount.currency &&
    money.amount === recent.amount.amount;
  return same ? "已付款" : "付款前";
}

export function toMoney(u: Understanding): Money | null {
  if (u.amount === null) return null;
  const currency = u.currency ?? "AUD";
  return { amount: Math.round(u.amount * minorPerMajor(currency)), currency };
}

export type QueryResult =
  | { ok: true; query: SpendQuery }
  // 缺什么就请用户补充；金额知道的话一起带出去（方案卡可以按实际金额算）
  | { ok: false; missing: string[]; amount: Money | null };

export function toSpendQuery(u: Understanding, date: string): QueryResult {
  const missing: string[] = [];
  const amount = toMoney(u);
  if (!amount) missing.push("这笔大概多少钱");
  if (!u.channel) missing.push("在门店付还是网上付");
  if (!amount || !u.channel) return { ok: false, missing, amount };

  return {
    ok: true,
    query: {
      amount,
      merchant: u.merchant ?? undefined,
      category: u.category ?? undefined,
      region: u.region ?? "澳大利亚",
      channel: u.channel,
      // 模型没说时按渠道补默认：线下一般收 Apple Pay，线上一般不收
      applePayAccepted: u.applePayAccepted ?? u.channel === "线下",
      date,
    },
  };
}
