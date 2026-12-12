// 交易页用到的几件事（M4 第 2 小步）：列出记录、给认不出的卡选卡、手动补录。
// 和存储无关：传进来哪个存储就用哪个，测试用内存存储，本机用文件，第 6 小步换 Supabase。

import {
  reconcileReminders,
  type ReconcileReminder,
} from "../statement/remind";
import type { MerchantExclusion } from "../recommend/exclusion";
import {
  MOCK_TODAY,
  progressItems as demoProgress,
  transactions as demoTransactions,
} from "../../data/mock/transactions";
import type { CardRecord } from "../card-schema";
import { CURRENCIES, minorPerMajor, type Currency } from "../money";
import type { UserState } from "../recommend/types";
import type { CampaignProgress, TransactionRecord } from "../types";
import { screenInput } from "../understand/guard";
import { labelKey } from "./card-match";
import { fillCategory, type CategoryGuesser } from "./category";
import { unmatchedClaim, waitingClaim } from "./claims";
import {
  computeProgress,
  type ProgressInput,
  type TxnCashback,
} from "./progress";
import type { TransactionStore } from "./store";
import { seenBy, type ActionResult, type Transaction } from "./types";

const NOT_COUNTED: TxnCashback = { kind: "unknown", note: "返现还没算" };

export function toRecord(
  tx: Transaction,
  cashback: TxnCashback = NOT_COUNTED,
  unmatched = false,
): TransactionRecord {
  return {
    ...(unmatched ? { unmatched: true } : {}),
    id: tx.id,
    date: tx.localDate,
    time: tx.localTime,
    merchant: tx.merchant,
    spend: tx.amount,
    cardId: tx.cardId,
    cardLabel: tx.cardLabel,
    refund: tx.kind === "refund",
    ...(tx.kind === "rebate" ? { rebate: true } : {}),
    source: tx.source,
    sources: seenBy(tx),
    status: tx.status,
    cashbackKind: cashback.kind,
    cashbackNote: cashback.note,
  };
}

const newestFirst = (a: Transaction, b: Transaction) =>
  `${b.localDate} ${b.localTime ?? ""}`.localeCompare(
    `${a.localDate} ${a.localTime ?? ""}`,
  ) || b.history[0].at.localeCompare(a.history[0].at);

export interface PageData {
  transactions: TransactionRecord[];
  progress: CampaignProgress[];
  progressToday: string; // 进度卡片按哪天算"还剩几天"
  demo: boolean;
  reminders: ReconcileReminder[]; // 该核对账单的提醒（M5 第 6 小步）；示例数据不提醒
}

export type ProgressContext = Omit<ProgressInput, "transactions">;

// 一条真实记录都没有时给示例（项目主人定，2026-12-05）：演示时页面不空；
// 有了第一笔真实记录就只显示真实的，交易和进度都从真实记录算（第 4 小步），两者不混在一起。
// 对话里说的、48 小时内还在等 Apple Pay 或短信的那笔，先不显示；到了 48 小时还没对上，显示成"待匹配"（第 5 小步）
export async function listForPage(
  store: TransactionStore | null,
  userId: string,
  ctx: ProgressContext,
  now: Date,
): Promise<PageData> {
  const { transactions: all, excluded } = await loadUserData(store, userId);
  const real = all.filter((t) => !waitingClaim(t, now));
  if (!real.length)
    return {
      transactions: demoTransactions,
      progress: demoProgress,
      progressToday: MOCK_TODAY,
      demo: true,
      reminders: [],
    };
  const { perTxn, progress } = computeProgress({
    ...ctx,
    transactions: real,
    excluded,
  });
  return {
    transactions: [...real]
      .sort(newestFirst)
      .map((tx) => toRecord(tx, perTxn[tx.id], unmatchedClaim(tx, now))),
    progress,
    progressToday: ctx.today,
    demo: false,
    reminders: reconcileReminders({
      cards: userCardsOf(ctx),
      transactions: real,
      perTxn,
      lastReconciled: store ? await store.lastReconciled(userId) : {},
      today: ctx.today,
      now,
    }),
  };
}

// 首页那一条提醒用（M5 第 6 小步）：和交易页同一套，交易页顶部显示全部，首页只显示第一条
export async function remindersFor(
  store: TransactionStore | null,
  userId: string,
  ctx: ProgressContext,
  now: Date,
): Promise<ReconcileReminder[]> {
  if (!store) return [];
  const [{ transactions, excluded }, lastReconciled] = await Promise.all([
    loadUserData(store, userId),
    store.lastReconciled(userId),
  ]);
  const real = transactions.filter((t) => !waitingClaim(t, now));
  if (!real.length) return [];
  const { perTxn } = computeProgress({ ...ctx, transactions: real, excluded });
  return reconcileReminders({
    cards: userCardsOf(ctx),
    transactions: real,
    perTxn,
    lastReconciled,
    today: ctx.today,
    now,
  });
}

const userCardsOf = (ctx: ProgressContext) =>
  ctx.library.cards.filter((c) => ctx.cardIds.includes(c.id));

// 规则引擎和对话里"查进度"要用的已用额度：从真实记录算；没有记录（或线上还没接数据库）就按都没用算
export async function usageFor(
  store: TransactionStore | null,
  userId: string,
  ctx: ProgressContext,
): Promise<UserState["usage"]> {
  const { transactions, excluded } = await loadUserData(store, userId);
  return transactions.length
    ? computeProgress({ ...ctx, transactions, excluded }).usage
    : {};
}

// 算进度要的用户数据：交易记录，和核对账单时确认过"不在活动范围"的店（M5 第 5 小步）
export async function loadUserData(
  store: TransactionStore | null,
  userId: string,
): Promise<{ transactions: Transaction[]; excluded: MerchantExclusion[] }> {
  if (!store) return { transactions: [], excluded: [] };
  const [transactions, excluded] = await Promise.all([
    store.list(userId),
    store.exclusions(userId),
  ]);
  return { transactions, excluded };
}

export type { ActionResult };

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

// 手动补录：刷实体卡、或者自动记账漏掉的。用户自己填的，直接算已确认。
// 算返现时按刷实体卡算（表单里没问付款方式）；商户不在常见商户表里的，存好以后让模型猜类别（第 4 小步）
export async function addManual(
  store: TransactionStore,
  userId: string,
  input: ManualInput,
  userCards: CardRecord[],
  today: string,
  now: Date,
  newId: () => string,
  guess?: CategoryGuesser,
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

  const tx: Transaction = {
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
  };
  await store.add(tx);
  await fillCategory(store, tx, guess);
  return { ok: true };
}
