// 核对结果写回记录（M5 第 5 小步"回流"）。运行：npm test
// 不调模型：截图读出来的行是手写的，走的是和线上一样的两个接口外壳（出报告、确认），存储用内存。
// 预计返现用真实卡库和备用汇率现算：A$2,000 在建行 Coles 预计返 ¥70（5% 封顶 ¥50 + 1% 封顶 ¥20）。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns } from "../cards";
import { fallbackFx } from "../fx";
import type { Money } from "../money";
import { isExcluded, merchantKey } from "../recommend/exclusion";
import { ownerCards, ownerProgressContext } from "../transactions/owner";
import { computeProgress } from "../transactions/progress";
import { MemoryTransactionStore } from "../transactions/store";
import type { Transaction } from "../transactions/types";
import type { ReconcileDecision, ReconcileReport } from "../types";
import { handleApply, handleReconcile } from "./http";
import type { StatementRow } from "./types";

const NOW = new Date("2026-12-21T10:00:00Z");
const ctx = ownerProgressContext("2026-12-21", fallbackFx);
const CCB = "ccb-study-visa-platinum";
const aud = (amount: number): Money => ({ amount, currency: "AUD" });
const cny = (amount: number): Money => ({ amount, currency: "CNY" });

let n = 0;
function tx(p: Partial<Transaction> = {}): Transaction {
  n += 1;
  return {
    id: `t${n}`,
    userId: "owner",
    cardId: CCB,
    cardLabel: "建设银行 畅享留学白金卡",
    merchant: "Coles",
    amount: aud(200000),
    localDate: "2026-12-01",
    localTime: "10:00",
    kind: "purchase",
    source: "apple_pay",
    seenBy: ["apple_pay"],
    status: "confirmed",
    history: [{ at: "2026-12-01T00:00:00Z", what: "测试" }],
    ...p,
  };
}
const row = (p: Partial<StatementRow> = {}): StatementRow => ({
  date: "2026-12-01",
  description: "COLES 0123 STH MELBOUR",
  amount: cny(917235),
  original: aud(200000),
  type: "purchase",
  ...p,
});
const cashback = (amount: number, date = "2026-12-04") =>
  row({
    date,
    description: "返现",
    amount: cny(amount),
    original: undefined,
    type: "cashback",
  });
const later = row({
  date: "2026-12-20",
  description: "还款",
  amount: cny(100000),
  original: undefined,
  type: "repayment",
});

// 出一份报告（存进 store），交回报告
async function report(
  store: MemoryTransactionStore,
  rows: StatementRow[],
): Promise<ReconcileReport> {
  const form = new FormData();
  form.set("cardId", CCB);
  form.append(
    "images",
    new File([new Uint8Array(10)], "s.jpg", { type: "image/jpeg" }),
  );
  const res = await handleReconcile(
    new Request("http://localhost/api/reconcile", {
      method: "POST",
      body: form,
    }),
    {
      read: async () => ({
        rows,
        dropped: 0,
        inputTokens: 1,
        outputTokens: 1,
        ms: 1,
      }),
      store,
      userId: "owner",
      cardIds: ownerCards().map((c) => c.id),
      progress: ctx,
      campaigns,
      now: NOW,
      newId: () => `r${++n}`,
    },
  );
  const body = await res.json();
  assert.equal(body.ok, true);
  return body.report;
}

async function apply(
  store: MemoryTransactionStore,
  id: string,
  decisions: Record<string, ReconcileDecision | string>,
) {
  const res = await handleApply(
    new Request("http://localhost/api/reconcile/apply", {
      method: "POST",
      body: JSON.stringify({ id, decisions }),
    }),
    {
      store,
      userId: "owner",
      userCards: ownerCards(),
      now: NOW,
      newId: () => `added${++n}`,
    },
  );
  return { status: res.status, body: await res.json() };
}

const progressOf = async (store: MemoryTransactionStore) =>
  computeProgress({
    ...ctx,
    transactions: await store.list("owner"),
    excluded: await store.exclusions("owner"),
  });

describe("报告存一份，确认时按存的那份改", () => {
  test("报告带 id 存进数据库；只有读出来的字段，没有截图", async () => {
    const store = new MemoryTransactionStore();
    await store.add(tx());
    const r = await report(store, [row(), cashback(5000), cashback(2000)]);
    assert.ok(r.id);
    const saved = await store.reconciliation("owner", r.id!);
    assert.deepEqual(saved?.report, r);
    assert.equal(saved?.applied, undefined);
    assert.ok(!JSON.stringify(saved).includes("image"));
  });

  test("找不到的报告 404；没选完、选了这一项不能选的 400；同一份确认两次 409", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), cashback(2000), later]); // 5% 没到，1% 到了
    const item = r.items.find((i) => i.txId === a.id)!;
    assert.equal((await apply(store, "nope", {})).status, 404);
    assert.equal((await apply(store, r.id!, {})).status, 400);
    assert.equal(
      (await apply(store, r.id!, { [item.id]: "remove" })).status,
      400,
    );
    assert.equal(
      (await apply(store, r.id!, { [item.id]: "accept" })).status,
      200,
    );
    assert.equal(
      (await apply(store, r.id!, { [item.id]: "accept" })).status,
      409,
    );
  });
});

describe("每种选择改了什么", () => {
  test("一致：标已核对，记下账单返了多少；交易页显示已返、和预计一致", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), cashback(5000), cashback(2000)]);
    const res = await apply(store, r.id!, {});
    assert.equal(res.status, 200);
    const [saved] = await store.list("owner");
    assert.equal(saved.status, "reconciled");
    assert.deepEqual(saved.checked?.cashback, cny(7000));
    assert.equal(saved.checked?.outcome, "match");
    const note = (await progressOf(store)).perTxn[a.id];
    assert.equal(note.kind, "received");
    assert.match(note.note, /^已返 ¥70\.00，和预计一致$/);
    assert.ok((await store.reconciliation("owner", r.id!))?.applied);
  });

  test("还没到账：记下'核对过，返现还没到'；Apple Pay 那笔待确认的改成已确认", async () => {
    const store = new MemoryTransactionStore();
    const a = tx({ status: "pending" });
    await store.add(a);
    const r = await report(store, [row(), later]);
    await apply(store, r.id!, { [r.items[0].id]: "not_yet" });
    const [saved] = await store.list("owner");
    assert.equal(saved.status, "confirmed");
    assert.equal(saved.checked?.outcome, "not_yet");
    assert.match(
      (await progressOf(store)).perTxn[a.id].note,
      /^预计返 ¥70\.00 · 核对过账单，返现还没到$/,
    );
  });

  test("这笔不返：5% 没到、选了这笔不返，这笔的 5% 按 0 算；1% 照常，和账单一致", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), cashback(2000), later]);
    const item = r.items.find((i) => i.txId === a.id)!;
    assert.deepEqual(
      item.missingLines?.map((l) => l.key),
      ["ccb-study-dining-5pct"],
    );
    const before = await progressOf(store);
    assert.deepEqual(
      before.usage["ccb-study-dining-5pct"]?.earned?.月,
      cny(5000),
    );
    await apply(store, r.id!, { [item.id]: "accept" });
    const p = await progressOf(store);
    assert.deepEqual(p.perTxn[a.id].expected, cny(2000));
    assert.match(p.perTxn[a.id].note, /^已返 ¥20\.00，和预计一致$/);
    // 5% 这个月的已返跟着变成 0，额度还剩满的 ¥100
    assert.equal(p.usage["ccb-study-dining-5pct"]?.earned?.月?.amount ?? 0, 0);
  });

  test("这笔不返，一分都没返：交易页说银行没返、为什么", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), later]);
    await apply(store, r.id!, { [r.items[0].id]: "accept" });
    const note = (await progressOf(store)).perTxn[a.id];
    assert.equal(note.kind, "none");
    assert.match(note.note, /^核对过账单：银行没返（资金池用完了）$/);
  });

  test("不在活动范围：只排除这家店的这一个活动；同一家店以后的消费也不算 5%，别的店照算", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), cashback(2000), later]);
    const item = r.items.find((i) => i.txId === a.id)!;
    assert.deepEqual(item.scopeCampaignIds, ["ccb-study-dining-5pct"]);
    const res = await apply(store, r.id!, { [item.id]: "out_of_scope" });
    assert.match(
      res.body.lines.join("\n"),
      /记住了：Coles 不在"境外餐饮商超笔笔 5% 返现"范围.+这笔少算 ¥50\.00/,
    );
    const excluded = await store.exclusions("owner");
    assert.deepEqual(
      excluded.map((e) => [e.campaignId, e.merchantKey]),
      [["ccb-study-dining-5pct", "coles"]],
    );
    const b = tx({ localDate: "2026-12-10", merchant: "COLES 0456 MELBOURNE" }); // 以后再去 Coles
    const w = tx({ localDate: "2026-12-11", merchant: "Woolworths" }); // 别的超市
    await store.add(b);
    await store.add(w);
    const p = await progressOf(store);
    assert.deepEqual(p.perTxn[a.id].expected, cny(2000)); // 只剩 1%
    assert.deepEqual(p.perTxn[b.id].counted, ["ccb-changxiang-1pct"]);
    assert.ok(p.perTxn[w.id].counted?.includes("ccb-study-dining-5pct"));
  });

  test("还差的只是不限商户的活动：不给'不在活动范围'，硬选也拒绝", async () => {
    const store = new MemoryTransactionStore();
    const a = tx();
    await store.add(a);
    const r = await report(store, [row(), cashback(5000), later]); // 5% 到了，1% 没到
    const item = r.items.find((i) => i.txId === a.id)!;
    assert.equal(item.scopeCampaignIds, undefined);
    assert.equal(
      (await apply(store, r.id!, { [item.id]: "out_of_scope" })).status,
      400,
    );
  });

  test("漏记的补进记录：来源账单、已核对，金额用原币；账单上没有的删掉；忽略、等等再看的不改", async () => {
    const store = new MemoryTransactionStore();
    const kmart = tx({
      localDate: "2026-12-05",
      merchant: "Kmart",
      amount: aud(1200),
    });
    const target = tx({
      localDate: "2026-12-06",
      merchant: "Target",
      amount: aud(3300),
    });
    await store.add(kmart);
    await store.add(target);
    const r = await report(store, [
      row({
        date: "2026-12-02",
        description: "UBER *TRIP",
        amount: cny(8427),
        original: aud(1840),
      }),
      row({
        date: "2026-12-03",
        description: "MYKI",
        amount: cny(2290),
        original: aud(500),
      }),
      later,
    ]);
    const id = (pred: (m: string) => boolean) =>
      r.items.find((i) => pred(i.merchant))!.id;
    const res = await apply(store, r.id!, {
      [id((m) => m.startsWith("UBER"))]: "add",
      [id((m) => m === "MYKI")]: "ignore",
      [id((m) => m === "Kmart")]: "remove",
      [id((m) => m === "Target")]: "wait",
    });
    assert.equal(res.status, 200);
    const after = await store.list("owner");
    assert.deepEqual(after.map((t) => t.merchant).sort(), [
      "Target",
      "UBER *TRIP",
    ]);
    const uber = after.find((t) => t.merchant === "UBER *TRIP")!;
    assert.equal(uber.source, "statement");
    assert.equal(uber.status, "reconciled");
    assert.deepEqual(uber.amount, aud(1840));
    assert.equal(uber.localDate, "2026-12-02");
    assert.equal(
      after.find((t) => t.merchant === "Target")!.checked,
      undefined,
    );
    // 删掉的那笔，存下来的报告里还有它的日期、商户、金额
    const saved = await store.reconciliation("owner", r.id!);
    assert.ok(
      saved?.report.items.some(
        (i) => i.merchant === "Kmart" && i.spend.amount === 1200,
      ),
    );
  });

  test("日志只记数量，不记商户和金额", async () => {
    const store = new MemoryTransactionStore();
    await store.add(tx({ merchant: "Coles Southbank" }));
    const r = await report(store, [row(), cashback(5000), cashback(2000)]);
    const logs: string[] = [];
    const info = console.info;
    console.info = (...args: unknown[]) => logs.push(args.join(" "));
    try {
      await apply(store, r.id!, {});
    } finally {
      console.info = info;
    }
    assert.deepEqual(logs, ["[reconcile] applied items=1 changed=1"]);
  });
});

describe("排除的店怎么认", () => {
  const list = [
    {
      campaignId: "c1",
      merchantKey: merchantKey("WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU"),
      merchant: "",
      at: "",
      reportId: "",
    },
  ];
  test("短信、Apple Pay、对话里写法不一样，只要是同一家店都认", () => {
    assert.equal(
      merchantKey("WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU"),
      merchantKey("Woolworths"),
    );
    assert.ok(isExcluded(list, "c1", "woolworths"));
    assert.ok(isExcluded(list, "c1", "Woolworths Metro Southbank"));
  });
  test("别的活动、别的店不受影响；太短的店名只认完全一样", () => {
    assert.ok(!isExcluded(list, "c2", "Woolworths"));
    assert.ok(!isExcluded(list, "c1", "Coles"));
    const short = [{ ...list[0], merchantKey: "ab" }];
    assert.ok(!isExcluded(short, "c1", "abc store"));
    assert.ok(isExcluded(short, "c1", "AB"));
  });
});
