// 该核对账单的提醒（M5 第 6 小步）。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fallbackFx } from "../fx";
import { ownerProgressContext } from "../transactions/owner";
import { remindersFor } from "../transactions/service";
import { latestApplied, MemoryTransactionStore } from "../transactions/store";
import type { Transaction } from "../transactions/types";
import type { Reconciliation } from "../types";
import { reconcileReminders, type RemindInput } from "./remind";
import { cards } from "../cards";

const TODAY = "2026-12-31";
const NOW = new Date("2026-12-31T01:00:00Z");
const CCB = "ccb-study-visa-platinum";
const ICBC = "icbc-travel-visa-platinum";
const BOC = "boc-zhuojun-visa-aud";
const myCards = cards.filter((c) => [CCB, ICBC, BOC].includes(c.id));

let n = 0;
function tx(p: Partial<Transaction> = {}): Transaction {
  n += 1;
  return {
    id: `t${n}`,
    userId: "owner",
    cardId: CCB,
    cardLabel: "建设银行",
    merchant: "Coles",
    amount: { amount: 2000, currency: "AUD" },
    localDate: "2026-12-20",
    localTime: "10:00",
    kind: "purchase",
    source: "apple_pay",
    seenBy: ["apple_pay", "sms"],
    status: "confirmed",
    history: [{ at: "2026-12-20T00:00:00Z", what: "测试" }],
    ...p,
  };
}

const remind = (
  transactions: Transaction[],
  extra: Partial<RemindInput> = {},
) =>
  reconcileReminders({
    cards: myCards,
    transactions,
    perTxn: {},
    lastReconciled: {},
    today: TODAY,
    now: NOW,
    ...extra,
  });

describe("两边对不上：请用户核对", () => {
  test("Apple Pay 记了、过了 48 小时短信还没来：提醒；不到 48 小时不提醒", () => {
    const old = tx({
      status: "pending",
      seenBy: ["apple_pay"],
      history: [{ at: "2026-12-28T00:00:00Z", what: "" }],
    });
    const fresh = tx({
      status: "pending",
      seenBy: ["apple_pay"],
      history: [{ at: "2026-12-30T12:00:00Z", what: "" }],
    });
    const r = remind([old]);
    assert.equal(r.length, 1);
    assert.equal(r[0].kind, "mismatch");
    assert.equal(
      r[0].text,
      "1 笔 Apple Pay 记了、银行短信一直没来，核对一下账单",
    );
    assert.deepEqual(remind([fresh]), []);
  });

  test("工行返利和预计对不上：提醒", () => {
    const a = tx({
      cardId: ICBC,
      rebate: {
        amount: { amount: 100, currency: "CNY" },
        localDate: "2026-12-22",
        localTime: null,
        bank: "工商银行",
        tail: "1234",
      },
    });
    const r = remind([a], {
      perTxn: { [a.id]: { kind: "mismatch", note: "", counted: [] } },
    });
    assert.equal(r[0].kind, "mismatch");
    assert.match(r[0].text, /^1 笔返利和预计对不上/);
    assert.equal(r[0].title, "工行 环球旅行 Plus 白金卡");
  });

  test("核对过的（不管选了什么）不再提醒对不上", () => {
    const a = tx({
      status: "pending",
      seenBy: ["apple_pay"],
      history: [{ at: "2026-12-28T00:00:00Z", what: "" }],
      checked: {
        at: "2026-12-30T00:00:00Z",
        reportId: "r",
        cashback: null,
        outcome: "not_yet",
      },
    });
    assert.equal(remind([a]).filter((r) => r.kind === "mismatch").length, 0);
  });
});

describe("满一个月提醒一次（项目主人定）", () => {
  test("从没核对过：第一笔满 30 天提醒，不到不提醒", () => {
    const r = remind([tx({ localDate: "2026-12-01" })]);
    assert.equal(r[0].kind, "due");
    assert.equal(
      r[0].text,
      "还没核对过账单，第一笔是 30 天前刷的，可以核对一下了",
    );
    assert.deepEqual(remind([tx({ localDate: "2026-12-02" })]), []);
  });

  test("上次核对满 30 天、之后又刷过卡：提醒；之后没刷过不提醒", () => {
    const last = { [CCB]: "2026-11-25T08:00:00Z" };
    const r = remind(
      [tx({ localDate: "2026-11-10" }), tx({ localDate: "2026-12-05" })],
      { lastReconciled: last },
    );
    assert.equal(r[0].text, "上次核对是 36 天前，可以核对一下这期账单了");
    assert.deepEqual(
      remind([tx({ localDate: "2026-11-10" })], { lastReconciled: last }),
      [],
    );
  });

  test("对不上的排前面；该核对的按隔得久排；一张卡对不上时不再重复提醒该核对；没刷过的卡不提醒", () => {
    const r = remind([
      tx({ cardId: BOC, localDate: "2026-11-01" }),
      tx({ cardId: ICBC, localDate: "2026-11-20" }),
      tx({
        cardId: CCB,
        localDate: "2026-10-01",
        status: "pending",
        seenBy: ["apple_pay"],
        history: [{ at: "2026-10-01T00:00:00Z", what: "" }],
      }),
    ]);
    assert.deepEqual(
      r.map((x) => [x.cardId, x.kind]),
      [
        [CCB, "mismatch"],
        [BOC, "due"],
        [ICBC, "due"],
      ],
    );
  });
});

describe("上次核对是哪天", () => {
  const rec = (cardId: string, at?: string): Reconciliation => ({
    id: `r${++n}`,
    userId: "owner",
    cardId,
    createdAt: "2026-12-01T00:00:00Z",
    report: { cardId, period: "", items: [] },
    ...(at ? { applied: { at, decisions: {}, lines: [] } } : {}),
  });

  test("只算确认过的那次，每张卡取最近的", () => {
    assert.deepEqual(
      latestApplied([
        rec(CCB, "2026-11-01T00:00:00Z"),
        rec(CCB, "2026-12-01T00:00:00Z"),
        rec(CCB),
        rec(ICBC),
      ]),
      { [CCB]: "2026-12-01T00:00:00Z" },
    );
  });

  test("接到交易页那一套：存储里有记录和核对，就交回提醒；没有记录不提醒", async () => {
    const store = new MemoryTransactionStore();
    const ctx = ownerProgressContext(TODAY, fallbackFx);
    assert.deepEqual(await remindersFor(store, "owner", ctx, NOW), []);
    await store.add(tx({ localDate: "2026-11-10" }));
    await store.saveReconciliation(rec(CCB, "2026-11-20T00:00:00Z"));
    assert.deepEqual(await remindersFor(store, "owner", ctx, NOW), []); // 核对之后没刷过
    await store.add(tx({ localDate: "2026-12-10" }));
    const r = await remindersFor(store, "owner", ctx, NOW);
    assert.equal(r.length, 1);
    assert.equal(r[0].text, "上次核对是 41 天前，可以核对一下这期账单了");
  });
});
