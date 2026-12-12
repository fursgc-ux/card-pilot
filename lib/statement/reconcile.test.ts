// 账单核对（M5 第 4 小步）：几张截图合成一份、和交易记录逐笔对、接口外壳。运行：npm test
// 不调模型：截图读出来的行是手写的（读得准不准是 npm run eval:statements 的事），这里测"读出来以后代码怎么对"。
// 预计返现用真实卡库和备用汇率现算（澳元 1 = 人民币 4.58）。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns } from "../cards";
import { fallbackFx } from "../fx";
import type { Money } from "../money";
import {
  allDecided,
  defaultDecisions,
  outcomeLines,
  summarize,
} from "../reconcile";
import { ownerCards, ownerProgressContext } from "../transactions/owner";
import { computeProgress } from "../transactions/progress";
import { MemoryTransactionStore } from "../transactions/store";
import type { Transaction } from "../transactions/types";
import { handleReconcile, type ReconcileDeps } from "./http";
import { mergeScreens } from "./merge";
import { reconcileStatement } from "./reconcile";
import type { StatementReader, StatementRow } from "./types";

const TODAY = "2026-12-06";
const NOW = new Date("2026-12-06T10:00:00Z");
const ctx = ownerProgressContext(TODAY, fallbackFx);
const CCB = "ccb-study-visa-platinum"; // 人民币入账，账单上另写澳元原币
const BOC = "boc-zhuojun-visa-aud"; // 澳元入账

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
    amount: aud(200000), // A$2,000：建行 5% 返 ¥50、1% 返 ¥20，两个活动都封顶，预计 ¥70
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

function row(p: Partial<StatementRow> = {}): StatementRow {
  return {
    date: "2026-12-01",
    description: "COLES 0123 STH MELBOUR",
    amount: cny(917235), // 银行自己的汇率，和我们的不一样
    original: aud(200000),
    type: "purchase",
    ...p,
  };
}
const cashback = (amount: number, date = "2026-12-04") =>
  row({
    date,
    description: "消费返现",
    amount: cny(amount),
    original: undefined,
    type: "cashback",
  });
const repayment = (date: string) =>
  row({
    date,
    description: "还款",
    amount: cny(100000),
    original: undefined,
    type: "repayment",
  });

function check(rows: StatementRow[], transactions: Transaction[], extra = {}) {
  const { perTxn } = computeProgress({ ...ctx, transactions });
  return reconcileStatement({
    cardId: CCB,
    rows,
    transactions,
    perTxn,
    campaigns,
    fx: fallbackFx,
    now: NOW,
    ...extra,
  });
}
const itemOf = (r: ReturnType<typeof check>, t: Transaction) =>
  r.items.find((i) => i.txId === t.id);

describe("消费、退款那几行配交易记录", () => {
  test("先比原币：建行人民币入账，下面小字的澳元和记录一分不差就算同一笔", () => {
    const a = tx();
    const r = check([row(), cashback(5000), cashback(2000)], [a]);
    assert.equal(r.items.length, 1);
    assert.equal(itemOf(r, a)?.result, "match");
  });

  test("币种一样就要一分不差：差 1 分就不算同一笔（漏记一笔、记录这边账单上没有）", () => {
    const a = tx({ cardId: BOC, amount: aud(5000), localDate: "2026-12-02" });
    const r = reconcileStatement({
      cardId: BOC,
      rows: [
        repayment("2026-11-28"),
        row({ date: "2026-12-02", amount: aud(5001), original: undefined }),
      ],
      transactions: [a],
      perTxn: {},
      campaigns,
      fx: fallbackFx,
      now: NOW,
    });
    assert.deepEqual(r.items.map((i) => i.result).sort(), [
      "missing_record",
      "record_only",
    ]);
  });

  test("只能换算着比的（账单只有人民币）：差 3% 以内算同一笔，再多就不算", () => {
    const a = tx({ amount: aud(2000) }); // 约 ¥91.60
    const ok = check([row({ amount: cny(9300), original: undefined })], [a]);
    assert.equal(itemOf(ok, a)?.result, "mismatch"); // 对上了，只是返现没到
    const far = check(
      [
        repayment("2026-11-28"),
        row({ amount: cny(9600), original: undefined }),
      ],
      [a],
    );
    assert.equal(itemOf(far, a)?.result, "record_only");
    assert.equal(
      far.items.filter((i) => i.result === "missing_record").length,
      1,
    );
  });

  test("日期前后 3 天以内能配，差 4 天就不算", () => {
    const a = tx();
    assert.equal(
      itemOf(check([row({ date: "2026-12-04" })], [a]), a)?.result,
      "mismatch",
    );
    const r = check(
      [repayment("2026-11-28"), row({ date: "2026-12-05" })],
      [a],
    );
    assert.equal(itemOf(r, a)?.result, "record_only");
  });

  test("同一天同一家刷了两笔一样的钱：两行配两笔，不会两行配到同一笔上", () => {
    const a = tx({ amount: aud(2000), localTime: "09:00" });
    const b = tx({ amount: aud(2000), localTime: "18:00" });
    const same = row({ amount: cny(9187), original: aud(2000) });
    const r = check([same, same], [a, b]);
    assert.equal(r.items.length, 2);
    assert.ok(r.items.every((i) => i.txId && i.result !== "record_only"));
  });

  test("退款对退款：对上了算一致，不比返现", () => {
    const refund = tx({
      kind: "refund",
      amount: aud(3000),
      localDate: "2026-12-03",
    });
    const r = check(
      [
        row({
          date: "2026-12-03",
          type: "refund",
          amount: cny(13700),
          original: aud(3000),
        }),
      ],
      [refund],
    );
    assert.equal(itemOf(r, refund)?.result, "match");
    assert.equal(itemOf(r, refund)?.note, "退款对上了");
  });

  test("别的卡的记录不管", () => {
    const other = tx({ cardId: BOC, localDate: "2026-12-02" });
    const r = check(
      [repayment("2026-11-28"), repayment("2026-12-05")],
      [other],
    );
    assert.equal(r.items.length, 0);
  });
});

describe("返现那几行配消费", () => {
  test("两个活动各返一行：都对上了，算一致，合计按人民币算", () => {
    const a = tx();
    const r = check([row(), cashback(5000), cashback(2000)], [a]);
    const item = itemOf(r, a)!;
    assert.equal(item.result, "match");
    assert.deepEqual(item.actualCashback, cny(7000));
    assert.deepEqual(r.totals, { expected: cny(7000), actual: cny(7000) });
    assert.ok(item.campaignTitle?.includes("、")); // 算在两个活动里
  });

  test("银行合成一行返总数，也算一致", () => {
    const a = tx();
    assert.equal(
      itemOf(check([row(), cashback(7000)], [a]), a)?.result,
      "match",
    );
  });

  test("只返了一行：对不上，说清哪个活动的还没看到；还差的那个不限商户，不给'不在活动范围'；选'还没到账'记的是差的那 ¥20", () => {
    const a = tx();
    const r = check([row(), cashback(5000)], [a]);
    const item = itemOf(r, a)!;
    assert.equal(item.result, "mismatch");
    assert.deepEqual(item.actualCashback, cny(5000));
    assert.match(item.note, /^已返 ¥50\.00，.+的 ¥20\.00 还没看到。/);
    // 还差的只是 1%：它不限商户，"不在活动范围"说不通，不给这个选项
    assert.deepEqual(
      item.missingLines?.map((l) => l.key),
      ["ccb-changxiang-1pct"],
    );
    assert.equal(item.scopeCampaignIds, undefined);
    assert.match(
      outcomeLines(r, { [item.id]: "not_yet" })[0],
      /^Coles 还差的 ¥20\.00 返现/,
    );
  });

  test("一行返现都没有：对不上，实际返现是空的；截图最后一天就是刷卡那天，最可能是还没到", () => {
    const a = tx();
    const item = itemOf(check([row()], [a]), a)!;
    assert.equal(item.result, "mismatch");
    assert.equal(item.actualCashback, null);
    assert.equal(item.reasons?.[0].kind, "timing");
    assert.match(
      item.note,
      /^账单上还没看到这笔的返现。最可能：这笔是截图里最后一天刷的/,
    );
  });

  test("返多了或返少了：说差多少", () => {
    const a = tx();
    const item = itemOf(check([row(), cashback(6000)], [a]), a)!;
    assert.equal(item.result, "mismatch");
    assert.match(item.note, /少了约 ¥10\.00/);
  });

  test("返现只配消费后 7 天以内的；更晚的配不上，放进'另外'说一声", () => {
    const a = tx();
    const r = check([row(), cashback(7000, "2026-12-09")], [a]);
    assert.equal(itemOf(r, a)?.result, "mismatch");
    assert.ok(r.extras?.some((e) => e.includes("没找到对应的消费")));
  });

  test("预计不返、账单上却返了：对不上，提醒可能是规则漏算了", () => {
    const a = tx();
    const r = reconcileStatement({
      cardId: CCB,
      rows: [row(), cashback(500)],
      transactions: [a],
      perTxn: {}, // 假装规则算出来这笔不返
      campaigns,
      fx: fallbackFx,
      now: NOW,
    });
    const item = itemOf(r, a)!;
    assert.equal(item.result, "mismatch");
    assert.equal(item.expectedCashback, null);
    assert.match(item.note, /规则漏算/);
  });

  test("消费在更早的账单里、返现在这几张截图里：照样配上，说一声", () => {
    const a = tx({ localDate: "2026-11-25" });
    const r = check(
      [repayment("2026-11-28"), cashback(7000, "2026-11-30")],
      [a],
    );
    const item = itemOf(r, a)!;
    assert.equal(item.result, "match");
    assert.match(item.note, /^这笔消费在更早的账单里/);
  });

  test("工行返利短信已经记过返了多少：账单上没拍到返现，按短信算", () => {
    const a = tx({
      rebate: {
        amount: cny(7000),
        localDate: "2026-12-04",
        localTime: null,
        bank: "工商银行",
        tail: "1234",
      },
    });
    assert.equal(itemOf(check([row()], [a]), a)?.result, "match");
  });
});

describe("返现少了：代码按顺序查原因（项目主人定，模型不判断）", () => {
  const later = repayment("2026-12-20"); // 截图拍到 12 月 20 日，离刷卡十来天，不是到账期的事

  test("账单上有几笔没记上的消费，加起来把建行 5% 每月 ¥100 的上限占满了：最可能是额度", () => {
    const a = tx({ localDate: "2026-12-10" });
    const r = check(
      [
        row({
          date: "2026-12-02",
          description: "WOOLWORTHS",
          amount: cny(458000),
          original: aud(100000),
        }),
        row({
          date: "2026-12-05",
          description: "COLES 0456",
          amount: cny(687000),
          original: aud(150000),
        }),
        row({ date: "2026-12-10" }),
        later,
      ],
      [a],
    );
    const item = itemOf(r, a)!;
    assert.equal(item.reasons?.[0].kind, "cap");
    assert.match(
      item.reasons![0].text,
      /^账单上还有 2 笔没记上的消费（WOOLWORTHS、COLES 0456），要是也算进"境外餐饮商超笔笔 5% 返现"，12 月的上限 ¥100\.00 到这笔就不够了$/,
    );
    assert.match(
      outcomeLines(r, { [item.id]: "accept" }).find((l) =>
        l.startsWith("Coles"),
      )!,
      /^Coles 的 ¥70\.00 返现不等了（额度满了）/,
    );
  });

  test("没记上的消费在这笔之后、或者加起来占不满上限：不说额度", () => {
    const a = tx({ localDate: "2026-12-03" });
    const r = check(
      [
        row({ date: "2026-12-03" }),
        row({
          date: "2026-12-08",
          description: "WOOLWORTHS",
          amount: cny(458000),
          original: aud(100000),
        }),
        later,
      ],
      [a],
    );
    assert.ok(!itemOf(r, a)!.reasons?.some((x) => x.kind === "cap"));
  });

  test("活动写了资金池、要报名：都列进可能的原因，顺序是额度类在前、报名在后", () => {
    const a = tx();
    const kinds = itemOf(check([row(), later], [a]), a)!.reasons!.map(
      (x) => x.kind,
    );
    assert.equal(kinds[0], "quota");
    assert.ok(kinds.indexOf("enroll") > kinds.lastIndexOf("quota"));
    assert.ok(!kinds.includes("timing"));
  });

  test("类别是模型猜的：放在最后，说清是猜的；类别是商户表里查到的不怀疑", () => {
    const guessed = tx({
      merchant: "Sunny Bistro",
      categoryGuess: { merchant: "Sunny Bistro", category: "餐饮" },
    });
    const g = itemOf(check([row(), later], [guessed]), guessed)!;
    assert.equal(g.reasons!.at(-1)?.kind, "category");
    assert.match(g.reasons!.at(-1)!.text, /^这家店按餐饮算是模型猜的/);
    const known = tx(); // Coles，表里是超市
    assert.ok(
      !itemOf(check([row(), later], [known]), known)!.reasons!.some(
        (x) => x.kind === "category",
      ),
    );
  });

  test("一条都查不出来：照实说查不出，建议等下次账单", () => {
    const a = tx();
    const r = check([row(), later], [a], { campaigns: [] });
    const item = itemOf(r, a)!;
    assert.deepEqual(item.reasons, []);
    assert.match(item.note, /查不出是额度、到账期还是报名的事/);
  });

  test("返多了不查原因，只让用户知道一声", () => {
    const a = tx();
    const item = itemOf(check([row(), cashback(9000)], [a]), a)!;
    assert.equal(item.result, "mismatch");
    assert.equal(item.reasons, undefined);
    assert.match(item.note, /多了约 ¥20\.00/);
  });
});

describe("记录有、账单上没有", () => {
  test("只在截图最早、最晚的日期之间找；最早那天、范围外的都不列", () => {
    const onFirst = tx({ localDate: "2026-11-28" });
    const middle = tx({ localDate: "2026-12-01", amount: aud(1000) });
    const after = tx({ localDate: "2026-12-07" });
    const r = check(
      [repayment("2026-11-28"), repayment("2026-12-05")],
      [onFirst, middle, after],
    );
    assert.deepEqual(
      r.items.map((i) => i.txId),
      [middle.id],
    );
    assert.equal(r.items[0].result, "record_only");
    assert.equal(r.period, "2026-11-28 到 2026-12-05");
  });

  test("对话里说的：48 小时内没配上的不列；账单上有就算对上；过了 48 小时还没对上的，提示多半记错了", () => {
    const claim = (at: string, p: Partial<Transaction> = {}) =>
      tx({
        source: "chat",
        seenBy: ["chat"],
        status: "pending",
        history: [{ at, what: "对话里说的" }],
        ...p,
      });
    const waiting = claim("2026-12-06T08:00:00Z", {
      localDate: "2026-12-02",
      amount: aud(1000),
    });
    const waitingOnStatement = claim("2026-12-06T08:00:00Z", {
      localDate: "2026-12-03",
      amount: aud(3000),
    });
    const stale = claim("2026-12-01T00:00:00Z", {
      localDate: "2026-12-01",
      amount: aud(500),
    });
    const r = check(
      [
        repayment("2026-11-28"),
        row({ date: "2026-12-03", amount: cny(13800), original: aud(3000) }),
        repayment("2026-12-05"),
      ],
      [waiting, waitingOnStatement, stale],
    );
    assert.equal(itemOf(r, waiting), undefined);
    assert.notEqual(itemOf(r, waitingOnStatement)?.result, "record_only");
    assert.equal(itemOf(r, stale)?.result, "record_only");
    assert.match(itemOf(r, stale)!.note, /多半是记错了/);
  });
});

describe("报告里的其他说明", () => {
  test("还款、手续费不用核对，说一声几行；读不出来的截图也说", () => {
    const r = check(
      [repayment("2026-11-28"), row({ type: "other", description: "年费" })],
      [],
      { unread: 1 },
    );
    assert.ok(r.extras?.some((e) => e.includes("2 行不用核对")));
    assert.ok(r.extras?.some((e) => e.includes("1 张截图没读出来")));
  });

  test("账单有、记录没有的一行：用原币显示金额，默认选'补进交易记录'", () => {
    const r = check([row()], []);
    assert.equal(r.items[0].result, "missing_record");
    assert.deepEqual(r.items[0].spend, aud(200000));
    assert.deepEqual(defaultDecisions(r), { [r.items[0].id]: "add" });
  });

  test("汇总用服务器算好的人民币合计；记录有账单没有的要选了才能确认，确认的话写清楚", () => {
    const a = tx({ localDate: "2026-12-02", merchant: "Kmart" });
    const r = check(
      [repayment("2026-11-28"), cashback(100, "2026-12-05")],
      [a],
    );
    const s = summarize(r);
    assert.deepEqual(s.actual, cny(0));
    assert.equal(allDecided(r, defaultDecisions(r)), false);
    const item = r.items.find((i) => i.result === "record_only")!;
    assert.match(
      outcomeLines(r, { [item.id]: "wait" })[0],
      /Kmart .+还没入账，留着/,
    );
    assert.match(
      outcomeLines(r, { [item.id]: "remove" })[0],
      /^删掉记错的一笔：Kmart/,
    );
  });
});

describe("几张截图合成一份", () => {
  const a = row({ date: "2026-12-03", description: "PAFU" });
  const b = row({ date: "2026-12-02", description: "Coles 0123" });
  const c = row({ date: "2026-12-01", description: "UBER" });

  test("相邻两张重叠的行只算一次，按日期从新到旧排", () => {
    const merged = mergeScreens([
      [a, b],
      [b, c],
    ]);
    assert.deepEqual(
      merged.map((r) => r.description),
      ["PAFU", "Coles 0123", "UBER"],
    );
  });

  test("同一张截图里出现两次的是真刷了两笔，合起来还是两笔；两张里描述抄得不一样也算同一行", () => {
    const merged = mergeScreens([
      [a, b, b],
      [{ ...b, description: "COLES  0123" }, c],
    ]);
    assert.equal(merged.filter((r) => r.date === b.date).length, 2);
  });
});

describe("接口：POST /api/reconcile", () => {
  const jpeg = (size = 10) =>
    new File([new Uint8Array(size)], "s.jpg", { type: "image/jpeg" });
  function request(fields: { cardId?: string; images?: File[] }) {
    const form = new FormData();
    if (fields.cardId) form.set("cardId", fields.cardId);
    for (const f of fields.images ?? []) form.append("images", f);
    return new Request("http://localhost/api/reconcile", {
      method: "POST",
      body: form,
    });
  }
  const reading = (rows: StatementRow[]) => ({
    rows,
    dropped: 0,
    inputTokens: 1,
    outputTokens: 1,
    ms: 1,
  });
  function deps(
    read: StatementReader,
    store: MemoryTransactionStore | null = new MemoryTransactionStore(),
  ): ReconcileDeps {
    return {
      read,
      store,
      userId: "owner",
      cardIds: ownerCards().map((c) => c.id),
      progress: ctx,
      campaigns,
      now: NOW,
      newId: () => "r1",
    };
  }
  const call = async (req: Request, d: ReconcileDeps) => {
    const res = await handleReconcile(req, d);
    return { status: res.status, body: await res.json() };
  };

  test("卡不对、没图、图太多、不是图片、太大：直接拒绝，不调模型", async () => {
    let called = 0;
    const d = deps(async () => {
      called += 1;
      return reading([]);
    });
    assert.equal(
      (await call(request({ cardId: "nope", images: [jpeg()] }), d)).status,
      400,
    );
    assert.equal((await call(request({ cardId: CCB }), d)).status, 400);
    assert.equal(
      (await call(request({ cardId: CCB, images: Array(6).fill(jpeg()) }), d))
        .status,
      400,
    );
    const gif = new File([new Uint8Array(10)], "a.gif", { type: "image/gif" });
    assert.equal(
      (await call(request({ cardId: CCB, images: [gif] }), d)).status,
      400,
    );
    assert.equal(
      (await call(request({ cardId: CCB, images: [jpeg(4_100_000)] }), d))
        .status,
      413,
    );
    assert.equal(called, 0);
  });

  test("线上没接数据库：说清楚，不调模型", async () => {
    const r = await call(
      request({ cardId: CCB, images: [jpeg()] }),
      deps(async () => reading([]), null),
    );
    assert.equal(r.status, 503);
  });

  test("一张都没读出来、或者读出来一行交易都没有：让用户换一张", async () => {
    const none = await call(
      request({ cardId: CCB, images: [jpeg()] }),
      deps(async () => null),
    );
    assert.equal(none.status, 422);
    const empty = await call(
      request({ cardId: CCB, images: [jpeg()] }),
      deps(async () => reading([])),
    );
    assert.equal(empty.status, 422);
  });

  test("读两张、合成一份、和记录对：交回报告；日志只记数量，不记商户和金额", async () => {
    const store = new MemoryTransactionStore();
    await store.add(tx({ merchant: "Coles Southbank" }));
    const screens = [
      reading([row(), cashback(5000)]),
      reading([cashback(5000), cashback(2000)]),
    ];
    let i = 0;
    const logs: string[] = [];
    const info = console.info;
    console.info = (...args: unknown[]) => logs.push(args.join(" "));
    try {
      const r = await call(
        request({ cardId: CCB, images: [jpeg(), jpeg()] }),
        deps(async () => screens[i++], store),
      );
      assert.equal(r.status, 200);
      assert.equal(r.body.ok, true);
      assert.equal(r.body.report.items.length, 1);
      assert.equal(r.body.report.items[0].result, "match");
    } finally {
      console.info = info;
    }
    assert.equal(logs.length, 1);
    assert.match(logs[0], /^\[reconcile\] screens=2 read=2 rows=3 items=1$/);
  });
});
