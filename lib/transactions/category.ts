// 一笔交易算哪类商户（M4 第 4 小步）：活动大多按类别认（"餐饮商超 5%"），类别定了才能算返现。
// 1. 常见商户表（data/merchant-categories.json）里有的，以表为准；
// 2. 表里没有的，交给模型猜一次（项目主人选的），存在交易上，页面上标"猜的"；
// 3. 同一家店以前猜过，直接用上次的，不再调模型。
// 猜类别是"理解"，交给模型；返现多少还是规则算（CLAUDE.md 第 4 节第 1 条）。

import { lookupCategory } from "../merchant-categories";
import type { MerchantCategory } from "../recommend/types";
import { labelKey } from "./card-match";
import type { TransactionStore } from "./store";
import type { Transaction } from "./types";

// 交回类别；null 是模型也说不准；undefined 是模型没答上（超时、出错），下次记账再试
export type CategoryGuesser = (
  merchant: string,
) => Promise<MerchantCategory | null | undefined>;

export interface CategoryInfo {
  category?: MerchantCategory;
  name?: string; // 表里的标准名（如短信里的"WOOLWORTHS/UNDERCROFT…"对应 Woolworths），活动点名商户时用
  guessed: boolean; // 模型猜的
  onlineOnly: boolean; // 只能网上付的商户（网购、外卖平台）
}

export function categoryOf(tx: Transaction): CategoryInfo {
  const entry = lookupCategory(tx.merchant);
  if (entry)
    return {
      category: entry.category,
      name: entry.name,
      guessed: false,
      onlineOnly: entry.onlineOnly,
    };
  const guess =
    tx.categoryGuess && tx.categoryGuess.merchant === tx.merchant
      ? tx.categoryGuess.category
      : null;
  return { category: guess ?? undefined, guessed: !!guess, onlineOnly: false };
}

// 还需不需要猜：表里没有，这个商户名也还没猜过
export function needsGuess(tx: Transaction): boolean {
  // 返利到账（M5 第 2 小步）不是在哪家店花的钱，不用猜类别
  if (tx.kind === "rebate") return false;
  return (
    !lookupCategory(tx.merchant) && tx.categoryGuess?.merchant !== tx.merchant
  );
}

// 记账之后补上类别：表里有、或已经猜过的，什么都不做；同一家店以前猜过的，照抄；都没有才调模型。
// 出错也不影响记账本身（这笔已经存好了），只是返现先按"不确定类别"算
export async function fillCategory(
  store: TransactionStore,
  tx: Transaction,
  guess: CategoryGuesser | undefined,
): Promise<Transaction> {
  if (!needsGuess(tx)) return tx;
  const key = labelKey(tx.merchant);
  const earlier = key
    ? (await store.list(tx.userId)).find(
        (t) =>
          t.id !== tx.id &&
          t.categoryGuess &&
          labelKey(t.categoryGuess.merchant) === key,
      )
    : undefined;
  const category = earlier
    ? earlier.categoryGuess!.category
    : guess
      ? await guess(tx.merchant)
      : undefined;
  if (category === undefined) return tx;
  const updated: Transaction = {
    ...tx,
    categoryGuess: { merchant: tx.merchant, category },
    history: [
      ...tx.history,
      {
        at: new Date().toISOString(),
        what: earlier
          ? `商户类别沿用同一家店上次的判断：${category ?? "说不准"}`
          : category
            ? `商户不在常见商户表里，模型猜是${category}`
            : "商户不在常见商户表里，模型也说不准是哪类",
      },
    ],
  };
  await store.update(updated);
  return updated;
}
