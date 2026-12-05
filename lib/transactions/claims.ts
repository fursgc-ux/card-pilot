// 对话里说"刚刚刷了 58"的那笔（M4 第 5 小步，PRD F2 时态；项目主人定，2026-12-05）。
//
// 用户说已经付了，当天又没有同金额的记账（快捷指令没触发，或者短信还没到）：
// 1. 先替他记下，但交易页和活动进度都先不算它；
// 2. 48 小时里来了同金额的 Apple Pay 或银行短信，就合成一笔：卡、商户、金额、时间都用自动记账的（比用户说的准）；
// 3. 48 小时还没对上，交易页出现一笔"待匹配"，用户选卡确认（之后和手动补录一样算进进度），或者删掉。
// 对上的规则和 Apple Pay、短信去重一样看金额（币种不同允许 3% 汇率误差），但用户多半没说是哪张卡，所以不看卡；
// 日期从用户说的那天起往后两天以内（短信偶尔隔天才到）。

import type { CardRecord } from "../card-schema";
import { daysBetween } from "../dates";
import type { FxTable } from "../fx";
import { formatMoney, type Money } from "../money";
import { screenInput } from "../understand/guard";
import { sameAmount } from "./match";
import { localDateTime } from "./parse";
import type { TransactionStore } from "./store";
import {
  seenBy,
  type ActionResult,
  type Transaction,
  type TransactionSource,
} from "./types";

export const CLAIM_WAIT_HOURS = 48;
const CLAIM_MATCH_DAYS = 2;
const CLAIM_LABEL = "对话里说的";

// 只有对话里说过、还没有任何自动记账对上的
export const isClaim = (t: Transaction) => {
  const by = seenBy(t);
  return by.length === 1 && by[0] === "chat";
};

// 还在等：没对上，用户也没确认
export const openClaim = (t: Transaction) =>
  isClaim(t) && t.status === "pending";

const hoursSince = (t: Transaction, now: Date) =>
  (now.getTime() - Date.parse(t.history[0]?.at ?? "")) / 3_600_000;

// 48 小时以内：交易页不显示
export const waitingClaim = (t: Transaction, now: Date) =>
  openClaim(t) && hoursSince(t, now) < CLAIM_WAIT_HOURS;

// 48 小时到了还没对上：交易页显示"待匹配"
export const unmatchedClaim = (t: Transaction, now: Date) =>
  openClaim(t) && !waitingClaim(t, now);

export interface ClaimInput {
  amount: Money;
  merchant?: string;
}

export type NoteResult = "noted" | "already" | "failed";

// 替用户记下对话里说的那笔。同一天同金额已经记过、还在等的，不再记一次（用户同一句话问两遍）
export async function noteClaim(
  store: TransactionStore,
  userId: string,
  input: ClaimInput,
  now: Date,
  newId: () => string,
): Promise<NoteResult> {
  if (!(input.amount.amount > 0)) return "failed";
  const { date, time } = localDateTime(undefined, now);
  const all = await store.list(userId);
  const same = all.find(
    (t) =>
      openClaim(t) &&
      t.localDate === date &&
      t.amount.amount === input.amount.amount &&
      t.amount.currency === input.amount.currency,
  );
  if (same) return "already";

  const said = input.merchant?.trim().slice(0, 80);
  const merchant = said && !screenInput(said).blocked ? said : null;
  await store.add({
    id: newId(),
    userId,
    cardId: null,
    cardLabel: CLAIM_LABEL,
    merchant: merchant ?? "（对话里没说商户）",
    amount: input.amount,
    localDate: date,
    localTime: time,
    kind: "purchase",
    source: "chat",
    seenBy: ["chat"],
    status: "pending",
    history: [
      {
        at: now.toISOString(),
        what: `用户在对话里说刚刚刷了这笔，等 Apple Pay 或银行短信对上（最多 ${CLAIM_WAIT_HOURS} 小时）`,
      },
    ],
  });
  return "noted";
}

// 自动记账进来时，找有没有对话里说过、还在等的那笔
export function findClaim(
  all: Transaction[],
  target: { amount: Money; kind: Transaction["kind"]; localDate: string },
  fx: FxTable,
): Transaction | null {
  if (target.kind !== "purchase") return null;
  const candidates = all.filter((t) => {
    if (!openClaim(t) || t.kind !== "purchase") return false;
    if (!sameAmount(t.amount, target.amount, fx)) return false;
    const days = daysBetween(t.localDate, target.localDate);
    return days >= 0 && days <= CLAIM_MATCH_DAYS;
  });
  // 几笔都对得上时，先配最早说的
  candidates.sort((a, b) =>
    `${a.localDate} ${a.localTime ?? ""}`.localeCompare(
      `${b.localDate} ${b.localTime ?? ""}`,
    ),
  );
  return candidates[0] ?? null;
}

// 合成一笔：卡、商户、金额、时间都用自动记账的；来源里留着"对话"
export function mergeIntoClaim(
  claim: Transaction,
  incoming: Pick<
    Transaction,
    | "cardId"
    | "cardLabel"
    | "amount"
    | "localDate"
    | "localTime"
    | "status"
    | "sms"
  > & { merchant: string | null; source: TransactionSource },
  at: string,
  what: string,
): Transaction {
  return {
    ...claim,
    cardId: incoming.cardId,
    cardLabel: incoming.cardLabel,
    merchant: incoming.merchant ?? claim.merchant,
    amount: incoming.amount,
    localDate: incoming.localDate,
    localTime: incoming.localTime,
    seenBy: [...seenBy(claim), incoming.source],
    ...(incoming.sms ? { sms: incoming.sms } : {}),
    status: incoming.status,
    history: [...claim.history, { at, what }],
  };
}

export const claimMessage = (claim: Transaction) =>
  `和你在对话里说的那笔（${formatMoney(claim.amount)}）对上了`;

// 待匹配的那笔，用户说是真的：选上卡，算已确认，之后和手动补录一样算进进度
export async function confirmClaim(
  store: TransactionStore,
  userId: string,
  id: string,
  cardId: string,
  userCards: CardRecord[],
  now: Date,
): Promise<ActionResult> {
  const card = userCards.find((c) => c.id === cardId);
  if (!card) return { ok: false, error: "只能选你自己的卡" };
  const target = (await store.list(userId)).find((t) => t.id === id);
  if (!target || !openClaim(target))
    return { ok: false, error: "这笔已经对上或处理过了，刷新看看" };
  await store.update({
    ...target,
    cardId: card.id,
    cardLabel: `${card.short}${card.name}`,
    status: "confirmed",
    history: [
      ...target.history,
      {
        at: now.toISOString(),
        what: `没等到 Apple Pay 或银行短信，用户确认了这笔：${card.short}${card.name}`,
      },
    ],
  });
  return { ok: true };
}

// 待匹配的那笔，用户说记错了：删掉。只能删对话里说的、还没对上的，别的交易删不了
export async function removeClaim(
  store: TransactionStore,
  userId: string,
  id: string,
): Promise<ActionResult> {
  const target = (await store.list(userId)).find((t) => t.id === id);
  if (!target || !openClaim(target))
    return { ok: false, error: "只能删对话里说的、还没对上的那笔" };
  await store.remove(id);
  return { ok: true };
}
