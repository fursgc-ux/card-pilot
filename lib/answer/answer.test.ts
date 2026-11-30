// 回答流程里不调模型的部分：数字核对、兜底模板、问答流程的分支。运行：npm test
// 理解和解释用假的函数代替，所以不花钱、结果固定。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ask, type AskContext } from "../ask";
import type { ClassifyResult } from "../qa/classify";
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
  shoppingAdvice: false,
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

// 单元测试里一律不调真模型：分流现在和理解同时发出，没替换的话会悄悄去调 DeepSeek
const offline = {
  classify: async (): Promise<ClassifyResult> => {
    throw new Error("单元测试不调真模型");
  },
};

describe("问答流程", () => {
  test("模型的解释数字都对得上：原样给用户", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      ...offline,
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
      ...offline,
      understand: fakeUnderstand(coles),
      explain: fakeExplain("用建行，大约能省 ¥99"),
    });
    assert.equal(result.usedTemplate, true);
    assert.deepEqual(result.check?.unknown, ["99"]);
    assert.equal(checkNumbers(result.text, result.facts!).ok, true);
  });

  test("解释超时：照样用模板给出推荐", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      ...offline,
      understand: fakeUnderstand(coles),
      explain: async () => {
        throw new Error("timeout");
      },
    });
    assert.equal(result.kind, "推荐");
    assert.equal(result.usedTemplate, true);
  });

  test("B29 不知道在门店还是网上买：不卡住，先给门店、网上两种付法的方案，再请补充", async () => {
    let shown: unknown = null;
    const result = await ask(
      "想买显示器 600",
      ctx,
      {
        ...offline,
        understand: fakeUnderstand(
          understanding({
            intent: "大额",
            amount: 600,
            currency: "AUD",
            missing: ["去门店买还是网上买"],
          }),
        ),
        explain: fakeExplain("不该被调用"),
      },
      { onCard: (card) => void (shown = card) },
    );
    assert.equal(result.kind, "待补充");
    // 补充时用代码写好的问法，不用模型的"购买渠道"这类含糊说法（B28）
    assert.match(result.text, /在门店付还是网上付/);
    assert.equal(result.card?.kind, "big_purchase");
    assert.ok(shown); // 卡片先发给了页面
    const titles =
      result.card?.kind === "big_purchase"
        ? result.card.cardBenefits.map((b) => b.title)
        : [];
    assert.ok(titles.some((t) => t.startsWith("门店付")));
    assert.ok(titles.some((t) => t.startsWith("网上付")));
  });

  test("第 6b 步 购物咨询：先给方案卡，标记要联网比价，不让用户自己报价格", async () => {
    const result = await ask("想买 AirPods Pro 3，在哪买最便宜？", ctx, {
      ...offline,
      understand: fakeUnderstand(
        understanding({
          intent: "大额",
          shoppingAdvice: true,
          category: "电子产品",
          missing: ["这笔大概多少钱"],
        }),
      ),
      explain: fakeExplain("不该被调用"),
    });
    assert.equal(result.kind, "待补充");
    assert.equal(result.agent, true);
    assert.equal(result.card?.kind, "big_purchase");
    assert.equal(
      result.text,
      "先按现在知道的给你比了一下各张卡，接着去网上查各家的价格。",
    );
  });

  test("第 6b 步 只问刷哪张卡：不联网比价", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      ...offline,
      understand: fakeUnderstand(coles),
      explain: fakeExplain("推荐用建行，这笔 A$58.00 在 Coles。"),
    });
    assert.equal(result.agent, false);
  });

  test("B28 回答反问：原来的问题一起交给理解，补充的话不再被当成新问题", async () => {
    let received: unknown;
    const previous = {
      question: "想买 iPhone 17 Pro，大概 1999 澳",
      askBack: "还想确认一下：在门店付还是网上付？",
    };
    await ask(
      "去 Officeworks 店里买",
      { ...ctx, previous },
      {
        ...offline,
        understand: async (_text: string, prev?: unknown) => {
          received = prev;
          return { kind: "失败", error: "测试", ms: 1 };
        },
        explain: fakeExplain("不该被调用"),
      },
    );
    assert.deepEqual(received, previous);
  });

  test("B28 原来的问题里有卡号，补充时也照样拦下", async () => {
    const result = await ask(
      "去店里",
      {
        ...ctx,
        previous: {
          question: "卡号 4123 4567 8901 2345 能用吗",
          askBack: "在门店付还是网上付？",
        },
      },
      {
        ...offline,
        understand: async () => {
          throw new Error("不该调到理解");
        },
      },
    );
    assert.equal(result.kind, "拦截");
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
        ...offline,
        understand: fakeUnderstand({ ...coles, pastTense: true }),
        explain: fakeExplain("不该被调用"),
      },
    );
    assert.equal(result.kind, "已付款");
    assert.match(result.text, /已经自动记上了/);
  });

  test("其他类问题：交给问答流程，分流、查事实、照事实回答", async () => {
    const fakeClassify = async (): Promise<ClassifyResult> => ({
      classification: {
        type: "查进度",
        campaignIds: ["ccb-study-dining-5pct"],
        cardIds: [],
        topic: null,
      },
      tokens: { input: 300, output: 20 },
      ms: 5,
    });
    const result = await ask("建行 5% 还剩多少", ctx, {
      ...offline,
      understand: fakeUnderstand(understanding({ intent: "其他" })),
      classify: fakeClassify,
      explain: fakeExplain("建行 5% 本月还剩 ¥100.00。"),
    });
    assert.equal(result.kind, "问答");
    assert.equal(result.usedTemplate, false);
    assert.equal(result.tokens.input, 100 + 300 + 200); // 理解 + 分流 + 解释
  });

  test("第 5 步：规则一算完就先通知（页面先出结论卡），之后才调模型写解释", async () => {
    const order: string[] = [];
    const result = await ask(
      "Coles 58 刀刷哪张",
      ctx,
      {
        ...offline,
        understand: fakeUnderstand(coles),
        explain: async () => {
          order.push("解释");
          return {
            text: "推荐用建行，这笔 A$58.00 在 Coles。",
            tokens: { input: 200, output: 40 },
            ms: 5,
          };
        },
      },
      { onCard: () => void order.push("结论") },
    );
    assert.deepEqual(order, ["结论", "解释"]);
    assert.ok(
      result.ms.card !== undefined && result.ms.card <= result.ms.total,
    );
  });

  test("并行：日常问答也发出了分流，它的用量算进总数（理解 100 + 解释 200 + 分流 300）", async () => {
    const result = await ask("Coles 58 刀刷哪张", ctx, {
      understand: fakeUnderstand(coles),
      explain: fakeExplain("推荐用建行，这笔 A$58.00 在 Coles。"),
      classify: async (): Promise<ClassifyResult> => ({
        classification: {
          type: "其他",
          campaignIds: [],
          cardIds: [],
          topic: null,
        },
        tokens: { input: 300, output: 20 },
        ms: 5,
      }),
    });
    assert.equal(result.kind, "推荐");
    assert.equal(result.tokens.input, 600);
  });

  test("并行：其他类问题用的是一开始就发出的那次分流，不会再调一次", async () => {
    let calls = 0;
    await ask("建行 5% 还剩多少", ctx, {
      understand: fakeUnderstand(understanding({ intent: "其他" })),
      explain: fakeExplain("建行 5% 本月还剩 ¥100.00。"),
      classify: async (): Promise<ClassifyResult> => {
        calls++;
        return {
          classification: {
            type: "查进度",
            campaignIds: ["ccb-study-dining-5pct"],
            cardIds: [],
            topic: null,
          },
          tokens: { input: 300, output: 20 },
          ms: 5,
        };
      },
    });
    assert.equal(calls, 1);
  });

  test('B22 一分钱都省不了：资料里不再有"推荐""第二选择"，只说刷哪张都没返现', async () => {
    const result = await ask(
      "Coles 58 刀刷哪张",
      { ...ctx, date: "2027-01-05" },
      {
        ...offline,
        understand: fakeUnderstand(coles),
        explain: fakeExplain("这笔刷哪张都没有返现。"),
      },
    );
    const facts = (result.facts ?? []).join("\n");
    assert.doesNotMatch(facts, /^推荐：|^第二选择：/m);
    assert.match(facts, /都没有进行中的活动/);
  });

  test("卡号：在两路模型调用之前就被拦下，理解和分流都没收到", async () => {
    let sent = false;
    const result = await ask("卡号 4123 4567 8901 2345", ctx, {
      understand: async () => {
        sent = true;
        throw new Error("卡号不该发给理解");
      },
      classify: async () => {
        sent = true;
        throw new Error("卡号不该发给分流");
      },
    });
    assert.equal(result.kind, "拦截");
    assert.equal(sent, false); // 两路模型调用都没发出
    assert.equal(result.tokens.input, 0);
  });
});
