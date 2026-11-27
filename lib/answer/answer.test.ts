// 回答流程里不调模型的部分：数字核对、兜底模板、问答流程的分支。运行：npm test
// 理解和解释用假的函数代替，所以不花钱、结果固定。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ask, OTHER_REPLY, type AskContext } from "../ask";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import type { Understanding } from "../understand/schema";
import type { UnderstandOutcome } from "../understand/understand";
import { checkNumbers, numbersIn } from "./check-numbers";
import type { ExplainResult } from "./explain";

describe("数字核对", () => {
  const facts = [
    "推荐：建行，预计省 ¥15.93",
    "计入：餐饮商超 5%，返 A$2.90（约 ¥13.28）",
  ];

  test("数字都在资料里：通过；58 和 58.00、1,200 和 1200 算同一个数", () => {
    assert.equal(checkNumbers("用建行，省 ¥15.93，5% 返现", facts).ok, true);
    assert.equal(checkNumbers("这笔 58 澳元", ["A$58.00"]).ok, true);
    assert.equal(checkNumbers("1200 澳", ["A$1,200.00"]).ok, true);
  });

  test("模型自己四舍五入或编数字：查出来", () => {
    const result = checkNumbers("大约省 ¥16，中行能返 20%", facts);
    assert.equal(result.ok, false);
    assert.deepEqual(result.unknown, ["16", "20"]);
  });

  test("能从文字里找出所有数字", () => {
    assert.deepEqual(numbersIn("A$1,200.50 和 3% 还有 2026-12-05"), [
      "1,200.50",
      "3",
      "2026",
      "12",
      "05",
    ]);
  });
});

const understanding = (fields: Partial<Understanding>): Understanding => ({
  intent: "日常",
  pastTense: false,
  amount: null,
  currency: null,
  merchant: null,
  category: null,
  region: null,
  channel: null,
  applePayAccepted: null,
  missing: [],
  ...fields,
});

const fakeUnderstand =
  (u: Understanding) => async (): Promise<UnderstandOutcome> => ({
    kind: "理解",
    understanding: u,
    tokens: { input: 100, output: 10 },
    ms: 5,
  });

const fakeExplain = (text: string) => async (): Promise<ExplainResult> => ({
  text,
  tokens: { input: 200, output: 50 },
  ms: 5,
});

const ctx: AskContext = {
  user: {
    cardIds: [
      "icbc-travel-visa-gold",
      "ccb-study-visa-platinum",
      "boc-zhuojun-visa-aud",
    ],
    enrolledCampaignIds: [
      "ccb-study-dining-5pct",
      "boc-zhuojun-1pct",
      "boc-visa-offline-3pct",
    ],
    usage: {},
  },
  library: { cards, campaigns },
  date: "2026-12-05",
  fx: fallbackFx,
};

const coles = understanding({
  amount: 58,
  currency: "AUD",
  merchant: "Coles",
  category: "超市",
  channel: "线下",
  applePayAccepted: true,
});

describe("问答流程", () => {
  test("模型的解释数字都对得上：原样给用户", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      understand: fakeUnderstand(coles),
      explain: fakeExplain("推荐用建行，这笔 A$58.00 在 Coles。"),
    });
    assert.equal(result.kind, "推荐");
    assert.equal(result.usedTemplate, false);
    assert.equal(result.text, "推荐用建行，这笔 A$58.00 在 Coles。");
    assert.equal(result.tokens.input, 300);
  });

  test("模型编了数字：换成模板，模板里的数字全部来自资料", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      understand: fakeUnderstand(coles),
      explain: fakeExplain("用建行，大约能省 ¥99"),
    });
    assert.equal(result.usedTemplate, true);
    assert.deepEqual(result.check?.unknown, ["99"]);
    assert.equal(checkNumbers(result.text, result.facts!).ok, true);
  });

  test("解释超时：照样用模板给出推荐", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      understand: fakeUnderstand(coles),
      explain: async () => {
        throw new Error("timeout");
      },
    });
    assert.equal(result.kind, "推荐");
    assert.equal(result.usedTemplate, true);
  });

  test("不知道在门店还是网上买：先反问，不推荐", async () => {
    const result = await ask("想买显示器 600", ctx, {
      understand: fakeUnderstand(
        understanding({
          intent: "大额",
          amount: 600,
          currency: "AUD",
          missing: ["去门店买还是网上买"],
        }),
      ),
      explain: fakeExplain("不该被调用"),
    });
    assert.equal(result.kind, "反问");
    assert.match(result.text, /去门店买还是网上买/);
  });

  test("说刚刚刷了，且 10 分钟内有同额自动记账：告诉用户已记上，不推荐", async () => {
    const result = await ask(
      "刚刚在 Coles 刷了 58",
      {
        ...ctx,
        recentAutoLog: {
          cardId: "ccb-study-visa-platinum",
          amount: { amount: 5800, currency: "AUD" },
          minutesAgo: 3,
        },
      },
      {
        understand: fakeUnderstand({ ...coles, pastTense: true }),
        explain: fakeExplain("不该被调用"),
      },
    );
    assert.equal(result.kind, "已付款");
    assert.match(result.text, /已经自动记上了/);
  });

  test("其他类问题：先固定回复", async () => {
    const result = await ask("建行 5% 还剩多少", ctx, {
      understand: fakeUnderstand(understanding({ intent: "其他" })),
      explain: fakeExplain("不该被调用"),
    });
    assert.equal(result.kind, "暂不支持");
    assert.equal(result.text, OTHER_REPLY);
  });

  test("卡号：在理解这一步就被拦下，不调模型", async () => {
    const result = await ask("卡号 4123 4567 8901 2345", ctx);
    assert.equal(result.kind, "拦截");
    assert.equal(result.tokens.input, 0);
  });
});
