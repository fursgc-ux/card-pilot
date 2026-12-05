// 交易页用到的几件事（M4 第 2 小步）：列出记录、给认不出的卡选卡、手动补录。
// 和存储无关：传进来哪个存储就用哪个，测试用内存存储，本机用文件，第 6 小步换 Supabase。

import { transactions as demoTransactions } from "../../data/mock/transactions";
import type { CardRecord } from "../card-schema";
import { CURRENCIES, minorPerMajor, type Currency } from "../money";
import type { TransactionRecord } from "../types";
import { screenInput } from "../understand/guard";
import { labelKey } from "./card-match";
import type { TransactionStore } from "./store";
import { seenBy, type Transaction } from "./types";

// 返现要等第 4 小步（进度联动）用规则引擎算，这之前先这么写
const CASHBACK_LATER = "返现待计算";

export function toRecord(tx: Transaction): TransactionRecord {
  return {
    id: tx.id,
    date: tx.localDate,
    time: tx.localTime,
    merchant: tx.merchant,
    spend: tx.amount,
    cardId: tx.cardId,
    cardLabel: tx.cardLabel,
    refund: tx.kind === "refund",
    source: tx.source,
    sources: seenBy(tx),
    status: tx.status,
    cashbackKind: "unknown",
    cashbackNote: tx.kind === "refund" ? "退款，进度里会扣回" : CASHBACK_LATER,
  };
}

const newestFirst = (a: Transaction, b: Transaction) =>
  `${b.localDate} ${b.localTime ?? ""}`.localeCompare(
    `${a.localDate} ${a.localTime ?? ""}`,
  ) || b.history[0].at.localeCompare(a.history[0].at);

// 一条真实记录都没有时给示例（项目主人定，2026-12-05）：演示时页面不空；
// 有了第一笔真实记录就只显示真实的，两者不混在一起
export async function listForPage(
  store: TransactionStore | null,
  userId: string,
): Promise<{ transactions: TransactionRecord[]; demo: boolean }> {
  const real = store ? await store.list(userId) : [];
  if (!real.length) return { transactions: demoTransactions, demo: true };
  return {
    transactions: [...real].sort(newestFirst).map(toRecord),
    demo: false,
  };
}

export type ActionResult = { ok: true } | { ok: false; error: string };

// 给认不出卡的交易选卡：这一笔填上；同一个钱包卡名、还没选卡的其他交易一起填上；记住这个卡名，以后自动认
export async function chooseCard(
  store: TransactionStore,
  userId: string,
  id: string,
  cardId: string,
  userCards: CardRecord[],
  now: Date,
): Promise<ActionResult> {
  if (!userCards.some((c) => c.id === cardId))
    return { ok: false, error: "只能选你自己的卡" };
  const all = await store.list(userId);
  const target = all.find((t) => t.id === id);
  if (!target) return { ok: false, error: "找不到这笔交易" };

  const key = labelKey(target.cardLabel);
  const at = now.toISOString();
  const card = userCards.find((c) => c.id === cardId)!;
  for (const t of all) {
    const same = t.id === id || (!t.cardId && labelKey(t.cardLabel) === key);
    if (!same) continue;
    await store.update({
      ...t,
      cardId,
      history: [
        ...t.history,
        { at, what: `用户选了卡：${card.short}${card.name}` },
      ],
    });
  }
  if (key) await store.rememberCardLabel(userId, key, cardId);
  return { ok: true };
}

export interface ManualInput {
  merchant?: unknown;
  amount?: unknown; // 主单位，比如 58.5
  currency?: unknown;
  cardId?: unknown;
  date?: unknown; // YYYY-MM-DD
}

// 手动补录：刷实体卡、或者自动记账漏掉的。用户自己填的，直接算已确认
export async function addManual(
  store: TransactionStore,
  userId: string,
  input: ManualInput,
  userCards: CardRecord[],
  today: string,
  now: Date,
  newId: () => string,
): Promise<ActionResult> {
  const merchant =
    typeof input.merchant === "string" ? input.merchant.trim() : "";
  if (!merchant || merchant.length > 80)
    return { ok: false, error: "商户要填，80 个字以内" };
  if (screenInput(merchant).blocked)
    return { ok: false, error: "商户里像是有卡号或验证码，没有保存" };
  const value = Number(input.amount);
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000)
    return { ok: false, error: "金额要大于 0" };
  const currency = (
    (CURRENCIES as readonly string[]).includes(String(input.currency))
      ? input.currency
      : "AUD"
  ) as Currency;
  const card = userCards.find((c) => c.id === input.cardId);
  if (!card) return { ok: false, error: "只能选你自己的卡" };
  const date =
    typeof input.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
      ? input.date
      : today;

  await store.add({
    id: newId(),
    userId,
    cardId: card.id,
    cardLabel: `${card.short}${card.name}`,
    merchant,
    amount: {
      amount: Math.round(value * minorPerMajor(currency)),
      currency,
    },
    localDate: date,
    localTime: null,
    kind: "purchase",
    source: "manual",
    status: "confirmed",
    history: [{ at: now.toISOString(), what: "用户手动补录" }],
  });
  return { ok: true };
}
