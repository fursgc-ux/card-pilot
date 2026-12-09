// 账单截图识别（M5 第 3 小步）：代码把关和评测打分。运行：npm test
// 不调模型：模型的读数是手写的，测的是"读出来以后代码怎么查、怎么打分"。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { statementCases } from "../../evals/statements/cases";
import { checkRows, type RawRow } from "./check";
import { normalizeDescription, scoreScreen, summarize } from "./score";
import type { StatementRow } from "./types";

const raw = (extra: Partial<RawRow> = {}): RawRow => ({
  date: "2026-11-24",
  description: "COLES 0123 STH MELBOUR",
  amount: 85,
  currency: "AUD",
  originalAmount: null,
  originalCurrency: null,
  type: "purchase",
  ...extra,
});

const toRaw = (r: StatementRow): RawRow => ({
  date: r.date,
  description: r.description,
  amount: r.amount.amount / 100,
  currency: r.amount.currency,
  originalAmount: r.original ? r.original.amount / 100 : null,
  originalCurrency: r.original?.currency ?? null,
  type: r.type,
});

describe("读出来的行由代码再查一遍", () => {
  test("正常的一行：金额换成分，原币和入账币种一样的不要", () => {
    const { rows, dropped } = checkRows([
      raw(),
      raw({
        amount: 84.27,
        currency: "¥",
        originalAmount: 18.4,
        originalCurrency: "AUD",
      }),
      raw({ originalAmount: 85, originalCurrency: "AUD" }),
    ]);
    assert.equal(dropped, 0);
    assert.deepEqual(rows[0].amount, { amount: 8500, currency: "AUD" });
    assert.deepEqual(rows[1].amount, { amount: 8427, currency: "CNY" });
    assert.deepEqual(rows[1].original, { amount: 1840, currency: "AUD" });
    assert.equal(rows[2].original, undefined);
  });

  test("格式不对的整行扔掉，不猜着改", () => {
    const bad = [
      raw({ date: "11-24" }),
      raw({ date: "2026-02-30" }),
      raw({ amount: 0 }),
      raw({ amount: 1.234 }),
      raw({ amount: 12.5, currency: "JPY" }),
      raw({ currency: "XYZ" }),
      raw({ description: "   " }),
      raw({ amount: 20_000_000 }),
    ];
    const { rows, dropped } = checkRows(bad);
    assert.equal(rows.length, 0);
    assert.equal(dropped, bad.length);
  });

  test("红线：描述里像完整卡号的（连着 12 位以上数字，空格横线也算连着）整行不要", () => {
    const { rows, dropped } = checkRows([
      raw({ description: "还款 6222 0212 3456 7890" }),
      raw({ description: "6222-0212-3456-7890" }),
      raw({ description: "BUNNINGS 365000 COLLINGW" }),
    ]);
    assert.equal(dropped, 2);
    assert.equal(rows[0].description, "BUNNINGS 365000 COLLINGW");
  });

  test("评测集的标准答案自己能过代码检查（不然模型读得再对也过不了）", () => {
    for (const c of statementCases) {
      const { rows, dropped } = checkRows(c.rows.map(toRaw));
      assert.equal(dropped, 0, c.id);
      assert.deepEqual(rows, c.rows, c.id);
    }
  });

  test("评测集：每家 2 张调试、1 张验收；截图里没有完整卡号", () => {
    for (const bank of ["建设银行", "工商银行", "中国银行"])
      assert.deepEqual(
        statementCases.filter((c) => c.bank === bank).map((c) => c.split),
        ["调试", "调试", "验收"],
      );
    for (const c of statementCases)
      assert.ok(!/\d{12,}/.test(JSON.stringify(c).replace(/[\s-]/g, "")), c.id);
  });
});

describe("评测打分：金额和类型必须全对", () => {
  const truth = statementCases.find((c) => c.id === "icbc-1")!.rows;

  test("全读对：过线", () => {
    const s = scoreScreen(truth, truth);
    assert.ok(s.pass);
    assert.equal(s.missing, 0);
    assert.equal(s.extra.length, 0);
  });

  test("把应还款额读成一行（多读）：不过线", () => {
    const s = scoreScreen(truth, [
      ...truth,
      {
        ...truth[0],
        description: "本期应还",
        amount: { amount: 45678, currency: "AUD" },
        type: "purchase",
      },
    ]);
    assert.equal(s.pass, false);
    assert.equal(s.extra.length, 1);
  });

  test("返利读成消费（类型错）、漏一行：都不过线", () => {
    const wrongType = truth.map((r, i) =>
      i === 0 ? { ...r, type: "purchase" as const } : r,
    );
    const t = scoreScreen(truth, wrongType);
    assert.equal(t.pass, false);
    assert.equal(t.rows[0].typeOk, false);
    assert.ok(t.rows[0].amountOk);
    const m = scoreScreen(truth, truth.slice(1));
    assert.equal(m.pass, false);
    assert.equal(m.missing, 1);
  });

  test("金额读错一位：不过线，配对靠日期和描述", () => {
    const off = truth.map((r, i) =>
      i === 1
        ? { ...r, amount: { amount: 8050, currency: "AUD" as const } }
        : r,
    );
    const s = scoreScreen(truth, off);
    assert.equal(s.pass, false);
    assert.equal(s.rows[1].amountOk, false);
    assert.ok(s.rows[1].descOk);
  });

  test("日期、描述读错是小错：照样过线，单独统计", () => {
    const soft = truth.map((r, i) =>
      i === 1
        ? { ...r, date: "2026-11-27", description: "coles 0123 sth melbour" }
        : r,
    );
    const s = scoreScreen(truth, soft);
    assert.ok(s.pass);
    assert.equal(s.rows[1].dateOk, false);
    assert.ok(s.rows[1].descOk); // 大小写不算错
    const sum = summarize([s]);
    assert.equal(sum.dateOk, truth.length - 1);
  });

  test("同一天同一家店两笔一样的钱：两笔都要读出来", () => {
    const twice = statementCases.find((c) => c.id === "icbc-3")!.rows;
    assert.ok(scoreScreen(twice, twice).pass);
    const once = twice.filter((_, i) => i !== 4);
    assert.equal(scoreScreen(twice, once).missing, 1);
  });

  test("描述比较不管空格、大小写和末尾的省略号", () => {
    assert.equal(
      normalizeDescription("UBER *EATS PENDING HELP.UB…"),
      normalizeDescription("uber *eats pending help.ub"),
    );
    assert.equal(
      normalizeDescription("UBER *EATS PENDING HELP.UB⋯"),
      normalizeDescription("UBER *EATS PENDING HELP.UB…"),
    );
  });
});
