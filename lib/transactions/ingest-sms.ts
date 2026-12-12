// 银行短信记账（M4 第 3 小步，PRD F3）：快捷指令收到银行消费短信时，把原文和收到的时间发过来。
// - 和已有的 Apple Pay（或手动补录）那笔对上了：标成"已确认"；
// - 对不上：新建一笔，来源是短信；
// - 预授权（金额以最终入账为准）、模型读的：都先记"待确认"；
// - 返利短信（工行"收入（消费返利）"）：配回对应的那笔消费，和预计返的对一对（M5 第 2 小步，lib/transactions/rebate.ts）。
// 原文只在这里读一遍，不存、不进日志。

import type { CardRecord } from "../card-schema";
import type { FxTable } from "../fx";
import { formatMoney } from "../money";
import { matchCard } from "./card-match";
import { claimMessage, findClaim, mergeIntoClaim } from "./claims";
import { findPartner } from "./match";
import { localDateTime } from "./parse";
import { computeProgress } from "./progress";
import { pickRebateTarget, rebateCandidates, rebateNote } from "./rebate";
import type { ProgressContext } from "./service";
import {
  checkReading,
  parseByRules,
  screenSms,
  worthReading,
  type ParsedSms,
  type SmsReader,
} from "./sms";
import type { TransactionStore } from "./store";
import { seenBy, type Rebate, type Transaction } from "./types";

export interface SmsInput {
  text?: unknown; // 短信原文
  time?: unknown; // 收到短信那一刻的手机本地时间，ISO 8601（不读正文里的时间：建行、工行写的是北京时间）
}

export interface SmsDeps {
  store: TransactionStore;
  userId: string;
  userCards: CardRecord[];
  fx: FxTable;
  now: Date;
  newId: () => string;
  readSms: SmsReader; // 规则认不出时的兜底（DeepSeek）
  progress: ProgressContext; // 返利短信要知道每笔预计返多少（M5 第 2 小步）
}

export type SmsResult =
  | {
      ok: true;
      outcome:
        | "matched"
        | "added"
        | "duplicate"
        | "rebate_matched" // 返利配上了，和预计一致：那笔标已核对
        | "rebate_mismatch" // 返利配上了，但和预计对不上：标红等用户核对
        | "rebate_unmatched"; // 返利没找到对应的消费：单独记一条
      transaction: Transaction | null;
      message: string;
    }
  | { ok: false; reason: string; error: string };

const DUPLICATE_MINUTES = 2;
const ONLINE = /网上支付|网上消费|网络支付|在线支付/;
const minutesOf = (time: string | null) =>
  time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null;

const SHORT: Record<string, string> = {
  建设银行: "建行",
  工商银行: "工行",
  中国银行: "中行",
};

export async function ingestSms(
  input: SmsInput,
  deps: SmsDeps,
): Promise<SmsResult> {
  const raw = typeof input.text === "string" ? input.text : "";
  if (raw.length > 500)
    return {
      ok: false,
      reason: "too_long",
      error: "短信太长，不像银行消费短信",
    };
  const screened = screenSms(raw);
  if (!screened.ok)
    return {
      ok: false,
      reason: screened.reason,
      error:
        screened.reason === "otp"
          ? "验证码短信不处理，没有记"
          : screened.reason === "card_number"
            ? "短信里像是有完整卡号，没有记"
            : "短信是空的",
    };
  const text = screened.text;

  let parsed: ParsedSms | null = parseByRules(text);
  if (!parsed && worthReading(text))
    parsed = checkReading(text, await deps.readSms(text));
  if (!parsed)
    return {
      ok: false,
      reason: "unrecognized",
      error: "这条短信没认出来，没有记。这笔可以靠 Apple Pay 或手动补录",
    };

  const short = SHORT[parsed.bank] ?? parsed.bank;
  const { date, time } = localDateTime(input.time, deps.now);
  const cardLabel = `${parsed.bank} 尾号${parsed.tail}`;
  const remembered = await deps.store.cardLabels(deps.userId);
  const cardId = matchCard(cardLabel, deps.userCards, remembered);
  const card = deps.userCards.find((c) => c.id === cardId);
  const all = await deps.store.list(deps.userId);

  if (parsed.kind === "cashback")
    return ingestRebate(
      parsed,
      { date, time, cardId, cardLabel, all, short },
      deps,
    );

  const kind = parsed.kind === "refund" ? "refund" : "purchase";
  const preauth = parsed.kind === "preauth";

  // 同一条短信发了两次（快捷指令重跑）：两分钟内、同尾号同金额同一天，只记一次
  const repeat = all.find(
    (t) =>
      t.sms?.tail === parsed.tail &&
      t.sms.bank === parsed.bank &&
      t.localDate === date &&
      t.amount.amount === parsed.amount.amount &&
      t.amount.currency === parsed.amount.currency &&
      (() => {
        const a = minutesOf(t.localTime);
        const b = minutesOf(time);
        return a !== null && b !== null && Math.abs(a - b) <= DUPLICATE_MINUTES;
      })(),
  );
  if (repeat)
    return {
      ok: true,
      outcome: "duplicate",
      transaction: repeat,
      message: `这条短信已经记过了：${repeat.merchant} ${formatMoney(repeat.amount)}`,
    };

  const at = deps.now.toISOString();
  const sms = {
    bank: parsed.bank,
    tail: parsed.tail,
    preauth,
    byModel: parsed.byModel,
    // 短信写了网上支付：算活动时按网上付（第 4 小步）。只记这一个是或否，原文照样不存
    ...(ONLINE.test(text) ? { online: true } : {}),
  };
  const how = parsed.byModel ? "（规则认不出，模型读的）" : "";

  // 先找还没被短信确认过的 Apple Pay 或手动补录记录
  const partner = findPartner(
    all.filter((t) => !seenBy(t).includes("sms")),
    { cardId, amount: parsed.amount, kind, localDate: date, localTime: time },
    deps.fx,
  );
  if (partner) {
    const updated: Transaction = {
      ...partner,
      seenBy: [...seenBy(partner), "sms"],
      sms,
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
            ? `${short}短信对上了，但是预授权，金额以最终入账为准，先不确认${how}`
            : `${short}短信对上了，已确认${how}`,
        },
      ],
    };
    await deps.store.update(updated);
    return {
      ok: true,
      outcome: "matched",
      transaction: updated,
      message: preauth
        ? `${short}短信对上了 ${partner.merchant} ${formatMoney(partner.amount)}，是预授权，等最终入账`
        : `${short}短信对上了：${partner.merchant} ${formatMoney(partner.amount)}，已确认`,
    };
  }

  // 用户在对话里说过"刚刚刷了"这笔（第 5 小步）：合成一笔，卡、金额、时间用短信的；商户短信里没写就用用户说的
  const claim = findClaim(
    all,
    { amount: parsed.amount, kind, localDate: date },
    deps.fx,
  );
  if (claim) {
    const confirmed = !preauth && !parsed.byModel;
    const merged = mergeIntoClaim(
      claim,
      {
        cardId,
        cardLabel,
        merchant: parsed.merchant,
        amount: parsed.amount,
        localDate: date,
        localTime: time,
        sms,
        status: confirmed ? "confirmed" : "pending",
        source: "sms",
      },
      at,
      `${short}短信到了，和对话里说的对上了${confirmed ? "，已确认" : "，预授权或模型读的，先不确认"}${how}`,
    );
    await deps.store.update(merged);
    return {
      ok: true,
      outcome: "matched",
      transaction: merged,
      message: `${short}短信${claimMessage(claim)}：${merged.merchant} ${formatMoney(merged.amount)}${confirmed ? "，已确认" : "（待确认）"}${card ? "" : "，没认出是哪张卡，到交易页选一下"}`,
    };
  }

  const transaction: Transaction = {
    id: deps.newId(),
    userId: deps.userId,
    cardId,
    cardLabel,
    merchant: parsed.merchant ?? "（短信里没写商户）",
    amount: parsed.amount,
    localDate: date,
    localTime: time,
    kind,
    source: "sms",
    seenBy: ["sms"],
    sms,
    // 规则读出的普通消费，银行说了就算数；预授权、模型读的先待确认
    status: preauth || parsed.byModel ? "pending" : "confirmed",
    history: [
      {
        at,
        what: `${short}短信记入，没有对上 Apple Pay 或手动补录的记录${how}`,
      },
      ...(cardId
        ? []
        : [{ at, what: `没认出${cardLabel}是哪张卡，等用户在交易页选` }]),
    ],
  };
  await deps.store.add(transaction);
  return {
    ok: true,
    outcome: "added",
    transaction,
    message: `已记下${short}短信里的一笔：${transaction.merchant} ${formatMoney(transaction.amount)}${
      card ? "" : "，没认出是哪张卡，到交易页选一下"
    }${transaction.status === "pending" ? "（待确认）" : ""}`,
  };
}

// 返利短信（M5 第 2 小步）：配回对应的那笔消费，和预计返的比一比。规则见 lib/transactions/rebate.ts
async function ingestRebate(
  parsed: ParsedSms,
  where: {
    date: string;
    time: string | null;
    cardId: string | null;
    cardLabel: string;
    all: Transaction[];
    short: string;
  },
  deps: SmsDeps,
): Promise<SmsResult> {
  const { date, time, cardId, cardLabel, all, short } = where;
  const fx = deps.progress.fx;
  const got = formatMoney(parsed.amount);

  // 同一条返利短信发了两次（快捷指令重跑）：同一家、同尾号、同金额、同一天、两分钟内，只记一次
  const same = (
    r: Omit<Rebate, "bank" | "tail"> & { bank?: string; tail?: string },
  ) => {
    const a = minutesOf(r.localTime);
    const b = minutesOf(time);
    return (
      r.bank === parsed.bank &&
      r.tail === parsed.tail &&
      r.localDate === date &&
      r.amount.amount === parsed.amount.amount &&
      r.amount.currency === parsed.amount.currency &&
      a !== null &&
      b !== null &&
      Math.abs(a - b) <= DUPLICATE_MINUTES
    );
  };
  const repeat = all.find(
    (t) =>
      (t.rebate && same(t.rebate)) ||
      (t.kind === "rebate" && same({ ...t, ...t.sms, localTime: t.localTime })),
  );
  if (repeat)
    return {
      ok: true,
      outcome: "duplicate",
      transaction: repeat,
      message: `这条${short}返利短信已经记过了：${got}`,
    };

  const at = deps.now.toISOString();
  const rebate: Rebate = {
    amount: parsed.amount,
    localDate: date,
    localTime: time,
    bank: parsed.bank,
    tail: parsed.tail,
  };
  // 每笔预计返多少：和交易页同一套算法（按规则、按顺序算到这笔为止的额度）
  const { perTxn } = computeProgress({
    ...deps.progress,
    transactions: all,
    excluded: await deps.store.exclusions(deps.userId),
  });
  const expectedOf = (tx: Transaction) => perTxn[tx.id]?.expected;
  const target = pickRebateTarget(
    rebateCandidates(all, cardId, date),
    parsed.amount,
    expectedOf,
    fx,
  );

  if (target) {
    const { tx, fits } = target;
    const { note } = rebateNote(expectedOf(tx), rebate, fx);
    const updated: Transaction = {
      ...tx,
      rebate,
      status: fits ? "reconciled" : tx.status,
      history: [
        ...tx.history,
        {
          at,
          what: fits
            ? `${short}返利短信到账 ${got}，和预计一致，标为已核对`
            : `${short}返利短信到账 ${got}，和预计对不上，等用户核对`,
        },
      ],
    };
    await deps.store.update(updated);
    return {
      ok: true,
      outcome: fits ? "rebate_matched" : "rebate_mismatch",
      transaction: updated,
      message: fits
        ? `${short}返利对上了：${tx.merchant} ${formatMoney(tx.amount)} ${note}，已核对`
        : `${short}返利到账，对应 ${tx.merchant} ${formatMoney(tx.amount)}：${note}`,
    };
  }

  const record: Transaction = {
    id: deps.newId(),
    userId: deps.userId,
    cardId,
    cardLabel,
    merchant: `${short}消费返利`,
    amount: parsed.amount,
    localDate: date,
    localTime: time,
    kind: "rebate",
    source: "sms",
    seenBy: ["sms"],
    sms: {
      bank: parsed.bank,
      tail: parsed.tail,
      preauth: false,
      byModel: parsed.byModel,
    },
    status: "confirmed",
    history: [
      {
        at,
        what: `${short}返利短信到账 ${got}，${cardId ? "7 天内没找到对得上的消费" : `没认出${cardLabel}是哪张卡`}，单独记一条`,
      },
    ],
  };
  await deps.store.add(record);
  return {
    ok: true,
    outcome: "rebate_unmatched",
    transaction: record,
    message: `${short}返利到账 ${got}，没找到对应的那笔消费，单独记了一条${cardId ? "" : "（没认出是哪张卡，到交易页选一下）"}`,
  };
}
