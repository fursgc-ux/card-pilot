// 什么时候提醒用户核对账单（M5 第 6 小步，PRD F5"什么时候核对"）。
// 项目主人定（2026-12-12）：提醒放交易页顶部，首页也显示最要紧的一条；一张卡离上次核对满一个月就提醒。
//
// 两种提醒，对不上的排前面：
// 1. 两边对不上：Apple Pay 记了、过了 48 小时银行短信还没来（金额不一样时短信会另记一笔，Apple Pay 这笔就一直等着）；
//    或者工行返利短信和预计对不上。核对过的（不管用户选了什么）不再算。
// 2. 该核对了：这张卡上次核对（确认过的那次）到今天满 30 天，而且这期间有新的刷卡；从没核对过的，从第一笔算起。
// 对话里说刷了、一直没等到银行记录的那笔不算在这里：交易页上它自己有"待匹配"，让用户选卡或删掉。

import type { CardRecord } from "../card-schema";
import { daysBetween } from "../dates";
import type { TxnCashback } from "../transactions/progress";
import { seenBy, type Transaction } from "../transactions/types";

export const REMIND_DAYS = 30;
const SMS_WAIT_MS = 48 * 3600 * 1000;

export interface ReconcileReminder {
  cardId: string;
  kind: "mismatch" | "due";
  title: string; // 哪张卡，"建行 畅享留学白金卡"
  text: string;
}

export interface RemindInput {
  cards: CardRecord[]; // 用户的卡
  transactions: Transaction[]; // 真实记录（不含还在等的对话记录）
  perTxn: Record<string, TxnCashback>;
  lastReconciled: Record<string, string>; // 卡 id → 上次确认核对的时间（ISO）
  today: string; // 用户当地的今天
  now: Date;
}

// Apple Pay 记了，48 小时还没等到短信
function smsMissing(t: Transaction, now: Date): boolean {
  const created = Date.parse(t.history[0]?.at ?? "");
  return (
    t.status === "pending" &&
    t.source === "apple_pay" &&
    !seenBy(t).includes("sms") &&
    Number.isFinite(created) &&
    now.getTime() - created > SMS_WAIT_MS
  );
}

export function reconcileReminders(input: RemindInput): ReconcileReminder[] {
  const { now, today } = input;
  const mismatch: ReconcileReminder[] = [];
  const due: { days: number; reminder: ReconcileReminder }[] = [];

  for (const card of input.cards) {
    const mine = input.transactions.filter((t) => t.cardId === card.id);
    if (mine.length === 0) continue;
    const title = `${card.short} ${card.name}`;

    const open = mine.filter((t) => !t.checked && t.status !== "reconciled");
    const noSms = open.filter((t) => smsMissing(t, now)).length;
    const rebate = open.filter(
      (t) => t.rebate && input.perTxn[t.id]?.kind === "mismatch",
    ).length;
    if (noSms + rebate > 0) {
      const parts = [
        noSms ? `${noSms} 笔 Apple Pay 记了、银行短信一直没来` : "",
        rebate ? `${rebate} 笔返利和预计对不上` : "",
      ].filter(Boolean);
      mismatch.push({
        cardId: card.id,
        kind: "mismatch",
        title,
        text: `${parts.join("，")}，核对一下账单`,
      });
      continue; // 已经提醒对不上了，不再重复提醒"该核对了"
    }

    const last = input.lastReconciled[card.id]?.slice(0, 10);
    const first = mine.map((t) => t.localDate).sort()[0];
    const since = last ?? first;
    const days = daysBetween(since, today);
    const fresh = last ? mine.some((t) => t.localDate > last) : true;
    if (days >= REMIND_DAYS && fresh)
      due.push({
        days,
        reminder: {
          cardId: card.id,
          kind: "due",
          title,
          text: last
            ? `上次核对是 ${days} 天前，可以核对一下这期账单了`
            : `还没核对过账单，第一笔是 ${days} 天前刷的，可以核对一下了`,
        },
      });
  }

  return [
    ...mismatch,
    ...due.sort((a, b) => b.days - a.days).map((d) => d.reminder),
  ];
}
