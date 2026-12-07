// 银行短信记账（M4 第 3 小步）。运行：npm test
// 样本是 docs/调研-银行短信格式.md 里脱敏过的三家真实短信（尾号、金额都改过）。模型用假的，不联网。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { initialSelectedCardIds } from "../../data/mock/cards";
import { cards } from "../cards";
import { fallbackFx } from "../fx";
import { ingestApplePay } from "./ingest";
import { ingestSms } from "./ingest-sms";
import { findPartner } from "./match";
import {
  checkReading,
  parseByRules,
  screenSms,
  stripSensitive,
  type ModelReading,
  type SmsReader,
} from "./sms";
import { needsGuess } from "./category";
import { ownerProgressContext } from "./owner";
import { computeProgress } from "./progress";
import { toRecord } from "./service";
import { MemoryTransactionStore } from "./store";
import type { Transaction } from "./types";

const S1 =
  "【建设银行】您尾号2046的龙卡信用卡11月10日07:52在WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU消费/预付款7.40澳元，当前可用额度xxxxx.xx元。实际消费金额以入账结算币种金额为准。";
const S2 =
  "您尾号7731信用卡11月24日16:39POS支出(消费COLES 0123 STH MELBOUR)25.30澳大利亚元。【工商银行】";
const S3 =
  "您尾号7731信用卡11月25日16:03收入（消费返利）1.70澳大利亚元。【工商银行】";
const S4 =
  "您的信用卡5520VISA Apple Pay于2026年11月07日，在ALDI S消费AUD18.20元。【中国银行】";
const S5 =
  "您的信用卡5520VISA Apple Pay于2026年11月08日myki t预授权AUD2.80元，以最终入账为准【中国银行】";

const userCards = cards.filter((c) => initialSelectedCardIds.includes(c.id));

function deps(store = new MemoryTransactionStore(), readSms?: SmsReader) {
  let n = 0;
  const calls: string[] = [];
  return {
    store,
    calls,
    userId: "owner",
    userCards,
    fx: fallbackFx,
    now: new Date("2026-12-05T08:52:00Z"),
    newId: () => `tx-${++n}`,
    readSms:
      readSms ??
      (async (text: string) => {
        calls.push(text);
        return null;
      }),
    progress: ownerProgressContext("2026-12-05", fallbackFx),
  };
}

const at = (hhmm: string, date = "2026-12-05") => `${date}T${hhmm}:00+11:00`;

describe("规则读三家短信（解析评测样本 S1–S5）", () => {
  test("建行：尾号、商户、金额、消费；可用额度先删掉", () => {
    const text = stripSensitive(S1);
    assert.doesNotMatch(text, /可用额度/);
    assert.deepEqual(parseByRules(text), {
      bank: "建设银行",
      tail: "2046",
      merchant: "WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU",
      amount: { amount: 740, currency: "AUD" },
      kind: "purchase",
      byModel: false,
    });
  });

  test('工行：消费、返利；币种写的是"澳大利亚元"', () => {
    assert.deepEqual(parseByRules(S2), {
      bank: "工商银行",
      tail: "7731",
      merchant: "COLES 0123 STH MELBOUR",
      amount: { amount: 2530, currency: "AUD" },
      kind: "purchase",
      byModel: false,
    });
    assert.equal(parseByRules(S3)?.kind, "cashback");
    assert.deepEqual(parseByRules(S3)?.amount, {
      amount: 170,
      currency: "AUD",
    });
  });

  test("中行：消费、预授权；币种写在金额前面", () => {
    assert.deepEqual(parseByRules(S4), {
      bank: "中国银行",
      tail: "5520",
      merchant: "ALDI S",
      amount: { amount: 1820, currency: "AUD" },
      kind: "purchase",
      byModel: false,
    });
    const s5 = parseByRules(S5);
    assert.equal(s5?.kind, "preauth");
    assert.equal(s5?.merchant, "myki t");
  });
});

describe("进来先过三道", () => {
  test("验证码短信：不解析、不交给模型、不存", async () => {
    const d = deps();
    const result = await ingestSms(
      {
        text: "【建设银行】您的验证码为 382914，消费 58.00 澳元，请勿泄露。",
        time: at("19:52"),
      },
      d,
    );
    assert.ok(!result.ok && result.reason === "otp");
    assert.equal(d.calls.length, 0);
    assert.equal(d.store.transactions.length, 0);
    assert.deepEqual(screenSms("您的动态码是 1234"), {
      ok: false,
      reason: "otp",
    });
  });

  test("像完整卡号的：整条不收", async () => {
    const result = await ingestSms(
      {
        text: "【中国银行】您的信用卡 4123 4567 8901 2345 消费 AUD18.20元",
        time: at("19:52"),
      },
      deps(),
    );
    assert.ok(!result.ok && result.reason === "card_number");
  });

  test("交给模型的正文里没有可用额度", async () => {
    const d = deps();
    // 改一下格式，让规则认不出，逼它交给模型
    const odd =
      "【建设银行】尾号2046信用卡12月5日在WOOLWORTHS完成一笔消费，金额7.40澳元，当前可用额度12345.67元。";
    await ingestSms({ text: odd, time: at("19:52") }, d);
    assert.equal(d.calls.length, 1);
    assert.doesNotMatch(d.calls[0], /可用额度|12345/);
  });

  test("不像银行交易的消息不发给模型", async () => {
    const d = deps();
    const result = await ingestSms(
      { text: "今晚吃什么", time: at("19:52") },
      d,
    );
    assert.ok(!result.ok && result.reason === "unrecognized");
    assert.equal(d.calls.length, 0);
  });
});

describe("模型兜底：读出来的要在原文里找得到", () => {
  const odd =
    "【建设银行】尾号2046信用卡12月5日在WOOLWORTHS完成一笔消费，金额7.40澳元。";
  const reading = (extra: Partial<ModelReading>): ModelReading => ({
    isTransaction: true,
    tail: "2046",
    merchant: "WOOLWORTHS",
    amount: 7.4,
    currency: "AUD",
    kind: "purchase",
    ...extra,
  });

  test("对得上原文：收下，标成模型读的", () => {
    const parsed = checkReading(odd, reading({}));
    assert.equal(parsed?.byModel, true);
    assert.deepEqual(parsed?.amount, { amount: 740, currency: "AUD" });
  });

  test("金额、尾号、币种是编的，或者说不是交易：都不收", () => {
    assert.equal(checkReading(odd, reading({ amount: 74 })), null);
    assert.equal(checkReading(odd, reading({ tail: "9999" })), null);
    assert.equal(checkReading(odd, reading({ currency: "USD" })), null);
    assert.equal(checkReading(odd, reading({ isTransaction: false })), null);
    assert.equal(checkReading(odd, null), null);
  });

  test("商户名不在原文里：不要商户，别的照收", () => {
    assert.equal(
      checkReading(odd, reading({ merchant: "Woolworths Metro" }))?.merchant,
      null,
    );
  });

  test("模型读出的新记录先记待确认", async () => {
    const d = deps(new MemoryTransactionStore(), async () => reading({}));
    const result = await ingestSms({ text: odd, time: at("19:52") }, d);
    assert.ok(result.ok && result.outcome === "added");
    assert.equal(result.transaction?.status, "pending");
    assert.equal(result.transaction?.sms?.byModel, true);
  });
});

describe("和 Apple Pay 配对（PRD F3 去重）", () => {
  const applePay = (
    merchant: string,
    amount: string,
    time: string,
    card = "中国银行 长城卓隽",
  ) => ({
    card,
    merchant,
    amount,
    time,
  });
  const boc = (amount: string, merchant = "ALDI S") =>
    `您的信用卡5520VISA Apple Pay于2026年12月05日，在${merchant}消费AUD${amount}元。【中国银行】`;

  test("先 Apple Pay 后短信：对上了，改成已确认，不新增", async () => {
    const d = deps();
    await ingestApplePay(applePay("Aldi", "A$18.20", at("19:50")), d);
    const result = await ingestSms(
      { text: boc("18.20"), time: at("19:51") },
      d,
    );
    assert.ok(result.ok && result.outcome === "matched");
    assert.equal(d.store.transactions.length, 1);
    const tx = d.store.transactions[0];
    assert.equal(tx.status, "confirmed");
    assert.deepEqual(tx.seenBy, ["apple_pay", "sms"]);
    assert.equal(tx.merchant, "Aldi");
    assert.equal(tx.sms?.tail, "5520");
  });

  test("先短信后 Apple Pay：合成一笔，商户用 Apple Pay 的", async () => {
    const d = deps();
    await ingestSms({ text: boc("18.20"), time: at("19:51") }, d);
    assert.equal(d.store.transactions[0].status, "confirmed");
    const result = await ingestApplePay(
      applePay("Aldi", "A$18.20", at("19:52")),
      d,
    );
    assert.ok(result.ok);
    assert.match(result.message, /和银行短信对上了/);
    assert.equal(d.store.transactions.length, 1);
    assert.equal(d.store.transactions[0].merchant, "Aldi");
    assert.deepEqual(d.store.transactions[0].seenBy, ["sms", "apple_pay"]);
  });

  test("对不上（金额不同）：短信新建一笔，银行说了就算已确认", async () => {
    const d = deps();
    await ingestApplePay(applePay("Aldi", "A$18.20", at("19:50")), d);
    const result = await ingestSms(
      { text: boc("25.00", "COLES"), time: at("20:10") },
      d,
    );
    assert.ok(result.ok && result.outcome === "added");
    assert.equal(d.store.transactions.length, 2);
    assert.equal(result.transaction?.status, "confirmed");
    assert.equal(result.transaction?.cardId, "boc-zhuojun-visa-aud");
  });

  test("同一天同卡两笔一样的钱：按先后配对", async () => {
    const d = deps();
    await ingestApplePay(applePay("Myki", "A$10.00", at("08:00")), d);
    await ingestApplePay(applePay("Myki", "A$10.00", at("18:00")), d);
    await ingestSms({ text: boc("10.00", "myki"), time: at("08:01") }, d);
    const [morning, evening] = d.store.transactions;
    assert.equal(morning.status, "confirmed");
    assert.equal(evening.status, "pending");
    await ingestSms({ text: boc("10.00", "myki"), time: at("18:02") }, d);
    assert.equal(d.store.transactions[1].status, "confirmed");
    assert.equal(d.store.transactions.length, 2);
  });

  test("预授权：对上了也先不确认，等最终入账", async () => {
    const d = deps();
    await ingestApplePay(applePay("myki", "A$2.80", at("19:50")), d);
    const preauth =
      "您的信用卡5520VISA Apple Pay于2026年12月05日myki t预授权AUD2.80元，以最终入账为准【中国银行】";
    const result = await ingestSms({ text: preauth, time: at("19:51") }, d);
    assert.ok(result.ok && result.outcome === "matched");
    assert.equal(d.store.transactions[0].status, "pending");
    assert.equal(d.store.transactions[0].sms?.preauth, true);
  });

  test("同一条短信发了两次：只记一次", async () => {
    const d = deps();
    await ingestSms({ text: boc("18.20"), time: at("19:51") }, d);
    const again = await ingestSms({ text: boc("18.20"), time: at("19:52") }, d);
    assert.ok(again.ok && again.outcome === "duplicate");
    assert.equal(d.store.transactions.length, 1);
  });

  test("午夜前后：Apple Pay 记在 23:58，短信 00:01 才到，跨一天也能配上；白天的不跨天", () => {
    const base: Transaction = {
      id: "a",
      userId: "owner",
      cardId: "boc-zhuojun-visa-aud",
      cardLabel: "中行",
      merchant: "7-Eleven",
      amount: { amount: 550, currency: "AUD" },
      localDate: "2026-12-05",
      localTime: "23:58",
      kind: "purchase",
      source: "apple_pay",
      status: "pending",
      history: [{ at: "x", what: "x" }],
    };
    const target = {
      cardId: "boc-zhuojun-visa-aud",
      amount: { amount: 550, currency: "AUD" as const },
      kind: "purchase" as const,
      localDate: "2026-12-06",
      localTime: "00:01",
    };
    assert.equal(findPartner([base], target, fallbackFx)?.id, "a");
    assert.equal(
      findPartner(
        [{ ...base, localTime: "14:00" }],
        { ...target, localTime: "14:05" },
        fallbackFx,
      ),
      null,
    );
  });

  test("币种不同（建行人民币入账卡的短信写人民币）：换算后差 3% 以内算同一笔", () => {
    const base: Transaction = {
      id: "a",
      userId: "owner",
      cardId: "ccb-study-visa-platinum",
      cardLabel: "建行",
      merchant: "Coles",
      amount: { amount: 5800, currency: "AUD" },
      localDate: "2026-12-05",
      localTime: "19:50",
      kind: "purchase",
      source: "apple_pay",
      status: "pending",
      history: [{ at: "x", what: "x" }],
    };
    const target = {
      cardId: "ccb-study-visa-platinum",
      kind: "purchase" as const,
      localDate: "2026-12-05",
      localTime: "19:51",
    };
    // A$58 按备用汇率约 ¥265.64
    assert.equal(
      findPartner(
        [base],
        { ...target, amount: { amount: 26800, currency: "CNY" } },
        fallbackFx,
      )?.id,
      "a",
    );
    assert.equal(
      findPartner(
        [base],
        { ...target, amount: { amount: 30000, currency: "CNY" } },
        fallbackFx,
      ),
      null,
    );
  });
});

describe("工行返利短信自动核对（M5 第 2 小步，PRD F5）", () => {
  // 工行卡（尾号 7731）的消费短信和返利短信；正文里的日期不读，按快捷指令传来的时间算
  const buy = (amount: string) =>
    `您尾号7731信用卡12月03日12:00POS支出(消费COLES 0123 STH MELBOUR)${amount}澳大利亚元。【工商银行】`;
  const rebate = (amount: string) =>
    `您尾号7731信用卡12月05日16:03收入（消费返利）${amount}澳大利亚元。【工商银行】`;
  const progress = (d: ReturnType<typeof deps>) =>
    computeProgress({
      ...ownerProgressContext("2026-12-05", fallbackFx),
      transactions: d.store.transactions,
    });
  const ICBC_2PCT = "icbc-travel-gold-2pct";

  test("对上了：配回那笔消费，标已核对，说明变成已返、和预计一致；进度不变", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-12-03") }, d);
    const before = progress(d);
    assert.match(before.perTxn["tx-1"].note, /^预计返 ¥7\.7\d/);

    const result = await ingestSms(
      { text: rebate("1.70"), time: at("16:03") },
      d,
    );
    assert.ok(result.ok && result.outcome === "rebate_matched");
    assert.match(
      result.message,
      /工行返利对上了：COLES .* A\$85\.00 已返 A\$1\.70/,
    );
    assert.equal(d.store.transactions.length, 1);
    const tx = d.store.transactions[0];
    assert.equal(tx.status, "reconciled");
    assert.deepEqual(tx.rebate?.amount, { amount: 170, currency: "AUD" });
    assert.equal(tx.rebate?.localDate, "2026-12-05");

    const after = progress(d);
    assert.equal(after.perTxn[tx.id].kind, "received");
    assert.match(
      after.perTxn[tx.id].note,
      /^已返 A\$1\.70（约 ¥7\.7\d），和预计一致$/,
    );
    // 项目主人定：进度照规则算，不按实际到账改
    assert.deepEqual(after.usage[ICBC_2PCT], before.usage[ICBC_2PCT]);
  });

  test("对不上、只有一笔候选：照样记在那笔上，状态不变，标红说少了多少", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-12-03") }, d);
    const result = await ingestSms(
      { text: rebate("1.00"), time: at("16:03") },
      d,
    );
    assert.ok(result.ok && result.outcome === "rebate_mismatch");
    const tx = d.store.transactions[0];
    assert.equal(tx.status, "confirmed");
    const note = progress(d).perTxn[tx.id];
    assert.equal(note.kind, "mismatch");
    assert.match(
      note.note,
      /已返 A\$1\.00（约 ¥4\.\d\d），预计 ¥7\.7\d，少了约 ¥3\.\d\d/,
    );
  });

  test("几笔候选里挑金额对得上的那笔", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-12-03") }, d);
    await ingestSms({ text: buy("50.00"), time: at("13:00", "2026-12-04") }, d);
    const result = await ingestSms(
      { text: rebate("1.00"), time: at("16:03") },
      d,
    );
    assert.ok(result.ok && result.outcome === "rebate_matched");
    const [a85, a50] = d.store.transactions;
    assert.equal(a50.rebate?.amount.amount, 100);
    assert.equal(a50.status, "reconciled");
    assert.equal(a85.rebate, undefined);
    assert.equal(a85.status, "confirmed");
  });

  test("几笔候选都对不上：不猜，单独记一条返利；不进进度、不猜类别、页面金额前加 +", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-12-03") }, d);
    await ingestSms({ text: buy("50.00"), time: at("13:00", "2026-12-04") }, d);
    const before = progress(d);
    const result = await ingestSms(
      { text: rebate("3.00"), time: at("16:03") },
      d,
    );
    assert.ok(result.ok && result.outcome === "rebate_unmatched");
    assert.match(result.message, /没找到对应的那笔消费，单独记了一条$/);
    assert.equal(d.store.transactions.length, 3);
    const record = d.store.transactions[2];
    assert.equal(record.kind, "rebate");
    assert.equal(record.cardId, "icbc-travel-visa-gold");
    assert.equal(needsGuess(record), false);
    assert.ok(d.store.transactions.slice(0, 2).every((t) => !t.rebate));

    const after = progress(d);
    assert.deepEqual(after.usage, before.usage);
    const row = toRecord(record, after.perTxn[record.id]);
    assert.equal(row.rebate, true);
    assert.equal(row.cashbackNote, "返利到账，没找到对应的那笔消费");
  });

  test("7 天以前的消费不配：返现一般几天内到", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-11-27") }, d);
    const result = await ingestSms(
      { text: rebate("1.70"), time: at("16:03") },
      d,
    );
    assert.ok(result.ok && result.outcome === "rebate_unmatched");
    assert.equal(d.store.transactions[0].rebate, undefined);
  });

  test("同一条返利短信发了两次：只记一次", async () => {
    const d = deps();
    await ingestSms({ text: buy("85.00"), time: at("12:00", "2026-12-03") }, d);
    await ingestSms({ text: rebate("1.70"), time: at("16:03") }, d);
    const again = await ingestSms(
      { text: rebate("1.70"), time: at("16:04") },
      d,
    );
    assert.ok(again.ok && again.outcome === "duplicate");
    assert.equal(d.store.transactions.length, 1);

    // 没配上的那种也一样
    const e = deps();
    await ingestSms({ text: rebate("1.70"), time: at("16:03") }, e);
    const twice = await ingestSms(
      { text: rebate("1.70"), time: at("16:04") },
      e,
    );
    assert.ok(twice.ok && twice.outcome === "duplicate");
    assert.equal(e.store.transactions.length, 1);
  });

  test("规则认得出返利短信 S3，不调模型", async () => {
    const d = deps();
    const result = await ingestSms({ text: S3, time: at("16:03") }, d);
    assert.ok(result.ok && result.outcome === "rebate_unmatched");
    assert.equal(d.calls.length, 0);
  });
});
