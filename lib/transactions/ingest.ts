// Apple Pay 记账（M4 第 1 小步，PRD F3）：快捷指令在付款后把卡名、商户、金额、时间发过来，记成"待确认"，
// 等银行短信到了再改成"已确认"（第 3 小步）。
//
// 三道检查都在代码里：
// 1. 红线：卡名、商户里像卡号或验证码的，整笔不收（卡号、验证码不该出现在这里，出现了就是哪里错了）；
// 2. 卡名对应：认不出是哪张卡也照记，卡空着，等用户在交易页选；
// 3. 幂等：快捷指令偶尔会重发、或者一笔触发两次。同一个卡名、同一金额、同一天、两分钟以内的，算同一笔，只记一次。
//    这和"Apple Pay 与短信去重"（同一张卡、同一天，第 3 小步）是两回事：那是两个来源对同一笔，这是同一个来源发了两遍。
// 之后再看能不能和别的来源合成一笔：先找银行短信先到的（第 3 小步），再找用户在对话里说过的（第 5 小步）。

import type { CardRecord } from "../card-schema";
import type { FxTable } from "../fx";
import { formatMoney, type Money } from "../money";
import { screenInput } from "../understand/guard";
import { labelKey, matchCard } from "./card-match";
import { claimMessage, findClaim, mergeIntoClaim } from "./claims";
import { findPartner } from "./match";
import { localDateTime, parseAmount } from "./parse";
import type { TransactionStore } from "./store";
import { seenBy, type Transaction } from "./types";

export interface ApplePayInput {
  card?: unknown; // 钱包里的卡名
  merchant?: unknown;
  amount?: unknown; // 钱包显示的金额，原样（"A$58.00"）
  currency?: unknown; // 可选：快捷指令能拿到币种代码时一起发
  time?: unknown; // ISO 8601，带手机时区
}

export interface IngestDeps {
  store: TransactionStore;
  userId: string;
  userCards: CardRecord[];
  fx: FxTable; // Apple Pay 和短信币种不同时，换算后比金额（第 3 小步）
  now: Date;
  newId: () => string;
}

export type IngestResult =
  | {
      ok: true;
      duplicate: boolean;
      transaction: Transaction;
      message: string; // 给快捷指令弹通知用的一句话
    }
  | { ok: false; error: string };

const DUPLICATE_MINUTES = 2;

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() && value.trim().length <= max
    ? value.trim()
    : null;

const minutesOf = (time: string | null) =>
  time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null;

const sameMoney = (a: Money, b: Money) =>
  a.amount === b.amount && a.currency === b.currency;

export async function ingestApplePay(
  input: ApplePayInput,
  deps: IngestDeps,
): Promise<IngestResult> {
  const cardLabel = text(input.card, 60);
  const merchant = text(input.merchant, 80);
  if (!cardLabel || !merchant)
    return { ok: false, error: "缺卡名或商户：快捷指令要把这两项都发过来" };

  if (screenInput(`${cardLabel} ${merchant}`).blocked)
    return {
      ok: false,
      error:
        "卡名或商户里像是有卡号或验证码，这笔没有记。请检查快捷指令发的内容",
    };

  const amount = parseAmount(input.amount, input.currency);
  if (!amount)
    return {
      ok: false,
      error: "金额认不出：要带货币符号或币种（比如 A$58.00）",
    };
  const refund =
    (typeof input.amount === "number" && input.amount < 0) ||
    (typeof input.amount === "string" && /^\s*[-−]/.test(input.amount));

  const { date, time } = localDateTime(input.time, deps.now);
  const existing = await deps.store.list(deps.userId);
  const remembered = await deps.store.cardLabels(deps.userId);
  const cardId = matchCard(cardLabel, deps.userCards, remembered);

  // Apple Pay 已经报过的（包括已经和短信、对话里说的合成了的那笔）：同一张卡、同一金额、同一天、两分钟内，算重发
  const repeat = existing.find((t) => {
    if (!seenBy(t).includes("apple_pay") || t.localDate !== date) return false;
    const sameCard =
      labelKey(t.cardLabel) === labelKey(cardLabel) ||
      (cardId !== null && t.cardId === cardId);
    if (!sameCard || !sameMoney(t.amount, amount)) return false;
    const a = minutesOf(t.localTime);
    const b = minutesOf(time);
    return a !== null && b !== null && Math.abs(a - b) <= DUPLICATE_MINUTES;
  });
  if (repeat)
    return {
      ok: true,
      duplicate: true,
      transaction: repeat,
      message: `这笔已经记过了：${repeat.merchant} ${formatMoney(repeat.amount)}`,
    };

  const card = deps.userCards.find((c) => c.id === cardId);
  const at = deps.now.toISOString();
  const kind = refund ? "refund" : "purchase";

  // 银行短信先到了（第 3 小步）：找还没有 Apple Pay 记录的那条短信，对上就合成一笔，标成已确认
  const partner = findPartner(
    existing.filter(
      (t) => t.source === "sms" && !seenBy(t).includes("apple_pay"),
    ),
    { cardId, amount, kind, localDate: date, localTime: time },
    deps.fx,
  );
  if (partner) {
    const preauth = !!partner.sms?.preauth;
    const merged: Transaction = {
      ...partner,
      merchant, // Apple Pay 的商户名比短信里的（"WOOLWORTHS/UNDERCROFT…"）好认
      seenBy: [...seenBy(partner), "apple_pay"],
      status:
        partner.status === "reconciled"
          ? "reconciled"
          : preauth
            ? "pending"
            : "confirmed",
      history: [
        ...partner.history,
        {
          at,
          what: preauth
            ? "Apple Pay 快捷指令也记到了这笔，是预授权，等最终入账"
            : "Apple Pay 快捷指令也记到了这笔，和短信对上了，已确认",
        },
      ],
    };
    await deps.store.update(merged);
    return {
      ok: true,
      duplicate: false,
      transaction: merged,
      message: `已记下：${merchant} ${formatMoney(amount)}，和银行短信对上了${preauth ? "（预授权，等最终入账）" : "，已确认"}`,
    };
  }

  // 用户在对话里说过"刚刚刷了"这笔（第 5 小步）：合成一笔，卡、商户、金额、时间用 Apple Pay 的，等银行短信确认
  const claim = findClaim(existing, { amount, kind, localDate: date }, deps.fx);
  if (claim) {
    const merged = mergeIntoClaim(
      claim,
      {
        cardId,
        cardLabel,
        merchant,
        amount,
        localDate: date,
        localTime: time,
        status: "pending",
        source: "apple_pay",
      },
      at,
      "Apple Pay 快捷指令记到了这笔，和对话里说的对上了，等银行短信确认",
    );
    await deps.store.update(merged);
    return {
      ok: true,
      duplicate: false,
      transaction: merged,
      message: `已记下：${merchant} ${formatMoney(amount)}，${claimMessage(claim)}，等银行短信确认`,
    };
  }

  const transaction: Transaction = {
    id: deps.newId(),
    userId: deps.userId,
    cardId,
    cardLabel,
    merchant,
    amount,
    localDate: date,
    localTime: time,
    kind,
    source: "apple_pay",
    seenBy: ["apple_pay"],
    status: "pending",
    history: [
      { at, what: "Apple Pay 快捷指令记入，等银行短信确认" },
      ...(cardId
        ? []
        : [{ at, what: `没认出"${cardLabel}"是哪张卡，等用户在交易页选` }]),
    ],
  };
  await deps.store.add(transaction);

  const what = `${refund ? "一笔退款，" : ""}${merchant} ${formatMoney(amount)}`;
  return {
    ok: true,
    duplicate: false,
    transaction,
    message: card
      ? `已记下：${what}（${card.short}${card.name}），等银行短信确认`
      : `已记下：${what}，没认出是哪张卡，到 Card Pilot 交易页选一下`,
  };
}
