// 规则计算引擎的测试。运行：npm test
// 汇率固定成好算的数：1 澳元 = 5 元人民币 = 0.5 美元（所以 1 美元 = 10 元），每个预期结果都能心算核对。
// 用的是真实卡库（data/cards/），日期固定在 2026-12-05。卡库改了，这里可能要跟着改。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns, cards } from "../cards";
import { convert, fetchFxRates, type FxTable } from "../fx";
import type { Money } from "../money";
import { evaluateCard, recommend } from "./engine";
import type { PaymentMethod, SpendQuery, UserState } from "./types";

const fx: FxTable = {
  date: "2026-12-05",
  base: "AUD",
  // 纽币、日元也取好算的数：1 澳元 = 1.25 纽币 = 100 日元
  rates: {
    AUD: 1,
    CNY: 5,
    USD: 0.5,
    NZD: 1.25,
    JPY: 100,
    GBP: 0.5,
    EUR: 0.6,
    HKD: 5,
  },
  provider: "测试汇率",
  isFallback: false,
};
const library = { cards, campaigns };
const aud = (dollars: number): Money => ({
  amount: Math.round(dollars * 100),
  currency: "AUD",
});
const cny = (yuan: number): Money => ({
  amount: Math.round(yuan * 100),
  currency: "CNY",
});
const usd = (dollars: number): Money => ({
  amount: Math.round(dollars * 100),
  currency: "USD",
});

function spend(dollars: number, extra: Partial<SpendQuery> = {}): SpendQuery {
  return {
    amount: aud(dollars),
    region: "澳大利亚",
    channel: "线下",
    applePayAccepted: true,
    date: "2026-12-05",
    ...extra,
  };
}

function user(extra: Partial<UserState> = {}): UserState {
  return { cardIds: [], enrolledCampaignIds: [], usage: {}, ...extra };
}

function run(
  cardId: string,
  query: SpendQuery,
  state: UserState,
  method: PaymentMethod = "Apple Pay",
) {
  const card = cards.find((c) => c.id === cardId)!;
  return evaluateCard(card, method, query, state, library, fx);
}

const line = (option: ReturnType<typeof run>, id: string) =>
  [...option.rewards, ...option.others].find((l) => l.campaignId === id)!;

describe("汇率换算", () => {
  test("澳元换人民币、美元换人民币，四舍五入到分", () => {
    assert.deepEqual(convert(aud(58), "CNY", fx), cny(290));
    assert.deepEqual(convert(usd(1.5), "CNY", fx), cny(15));
    assert.deepEqual(convert({ amount: 1, currency: "AUD" }, "USD", fx), {
      amount: 1,
      currency: "USD",
    }); // 0.5 分进成 1 分
  });

  test("日元没有小数：1,000 日元 = 10 澳元 = 1,000 分", () => {
    assert.deepEqual(
      convert({ amount: 1000, currency: "JPY" }, "AUD", fx),
      aud(10),
    );
    assert.deepEqual(convert(aud(58), "JPY", fx), {
      amount: 5800,
      currency: "JPY",
    });
  });

  test("接口挂了就用备用汇率，并标出来", async () => {
    const broken = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const table = await fetchFxRates("2026-12-05", "2026-11-27", broken);
    assert.equal(table.isFallback, true);
  });

  test("过去的日期取当天历史汇率，今天和以后取最新汇率", async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      return new Response(
        JSON.stringify({
          amount: 1,
          base: "AUD",
          date: "2026-11-20",
          rates: {
            CNY: 4.6,
            USD: 0.65,
            NZD: 1.23,
            JPY: 109,
            GBP: 0.51,
            EUR: 0.61,
            HKD: 5.35,
          },
        }),
      );
    }) as unknown as typeof fetch;
    const past = await fetchFxRates("2026-11-20", "2026-11-27", fake);
    await fetchFxRates("2026-12-05", "2026-11-27", fake);
    assert.match(urls[0], /\/v1\/2026-11-20\?/);
    assert.match(urls[1], /\/v1\/latest\?/);
    assert.equal(past.rates.CNY, 4.6);
    assert.equal(past.isFallback, false);
  });
});

describe("单条活动怎么算", () => {
  const enrolledDining = user({
    enrolledCampaignIds: ["ccb-study-dining-5pct"],
  });

  test("B04 几条上限同时生效：每笔 ¥50 先截，本月只剩 ¥30 再截", () => {
    // A$300 超市 = ¥1,500，5% = ¥75 → 每笔最多 ¥50 → 本月已返 ¥70，只剩 ¥30
    const state = user({
      enrolledCampaignIds: ["ccb-study-dining-5pct"],
      usage: { "ccb-study-dining-5pct": { earned: { 月: cny(70) } } },
    });
    const option = run(
      "ccb-study-visa-platinum",
      spend(300, { category: "超市" }),
      state,
    );
    const dining = line(option, "ccb-study-dining-5pct");
    assert.equal(dining.status, "计入");
    assert.deepEqual(dining.amount, cny(30));
    assert.deepEqual(dining.capRemaining, cny(0));
  });

  test("B08 默认叠加：建行餐饮商超 5% 和畅享 1% 一起拿", () => {
    // 同一笔 A$100 超市 = ¥500：5% 是 ¥25，1% 是 ¥5，一共 ¥30
    const option = run(
      "ccb-study-visa-platinum",
      spend(100, { category: "超市" }),
      enrolledDining,
    );
    assert.deepEqual(option.saving, cny(30));
    assert.equal(option.rewards.length, 2);
  });

  test("条款写明不同享的，只拿返得多的那条", () => {
    // 假设 5% 的条款写了"不与畅享 1% 同享"：只算 ¥25
    const exclusive = {
      cards,
      campaigns: campaigns.map((c) =>
        c.id === "ccb-study-dining-5pct"
          ? { ...c, exclusiveWith: ["ccb-changxiang-1pct"] }
          : c,
      ),
    };
    const card = cards.find((c) => c.id === "ccb-study-visa-platinum")!;
    const option = evaluateCard(
      card,
      "Apple Pay",
      spend(100, { category: "超市" }),
      enrolledDining,
      exclusive,
      fx,
    );
    assert.deepEqual(option.saving, cny(25));
    const blocked = line(option, "ccb-changxiang-1pct");
    assert.equal(blocked.status, "不可叠加");
    assert.ok(blocked.reasons.some((r) => r.includes("餐饮商超")));
  });

  test("商户类别不在范围：Kmart 是购物，5% 不适用，退回 1%", () => {
    const option = run(
      "ccb-study-visa-platinum",
      spend(50, { merchant: "Kmart", category: "购物" }),
      enrolledDining,
    );
    assert.equal(line(option, "ccb-study-dining-5pct").status, "不适用");
    assert.deepEqual(option.saving, cny(2.5)); // ¥250 × 1%
  });

  test("不知道商户类别时，限定类别的活动标'可能适用'，不硬算", () => {
    const option = run(
      "ccb-study-visa-platinum",
      spend(50, { merchant: "某家小店" }),
      enrolledDining,
    );
    assert.equal(line(option, "ccb-study-dining-5pct").status, "可能适用");
  });

  test("需要报名但没报名：不算进这笔，单独算出报名后能拿多少", () => {
    const option = run("boc-zhuojun-visa-aud", spend(100), user());
    assert.equal(line(option, "boc-zhuojun-1pct").status, "未报名");
    assert.deepEqual(option.saving, cny(0));
    assert.ok(option.savingIfEnrolled.amount > 0);
  });

  test("B07 银行活动自动拼到中行卡上：线下 3%，美元上限换算", () => {
    // A$100 = US$50，3% = US$1.50 = ¥15
    const state = user({ enrolledCampaignIds: ["boc-visa-offline-3pct"] });
    const option = run("boc-zhuojun-visa-aud", spend(100), state);
    const offline = line(option, "boc-visa-offline-3pct");
    assert.equal(offline.level, "银行");
    assert.deepEqual(offline.amount, usd(1.5));
    assert.deepEqual(offline.amountCny, cny(15));
  });

  test("外币上限：每月 US$30，本月已返 US$20，A$2,000 的 3% 只能拿 US$10", () => {
    const state = user({
      enrolledCampaignIds: ["boc-visa-offline-3pct"],
      usage: { "boc-visa-offline-3pct": { earned: { 月: usd(20) } } },
    });
    const offline = line(
      run("boc-zhuojun-visa-aud", spend(2000), state),
      "boc-visa-offline-3pct",
    );
    assert.deepEqual(offline.amount, usd(10));
  });

  test("Apple Pay 专属活动：刷实体卡就不算", () => {
    const state = user({ enrolledCampaignIds: ["boc-visa-applepay-1pct"] });
    assert.equal(
      line(
        run("boc-zhuojun-visa-aud", spend(100), state, "Apple Pay"),
        "boc-visa-applepay-1pct",
      ).status,
      "计入",
    );
    assert.equal(
      line(
        run("boc-zhuojun-visa-aud", spend(100), state, "刷实体卡"),
        "boc-visa-applepay-1pct",
      ).status,
      "不适用",
    );
  });

  test("写了'线下'的活动，线上用 Apple Pay 付也不算", () => {
    const state = user({ enrolledCampaignIds: ["boc-visa-offline-3pct"] });
    const online = run(
      "boc-zhuojun-visa-aud",
      spend(100, { channel: "线上" }),
      state,
      "Apple Pay",
    );
    assert.equal(line(online, "boc-visa-offline-3pct").status, "不适用");
  });

  test("超额返：本月累计跨过 US$1,500，只返超出的那部分", () => {
    // 本月已刷 US$1,400，这笔 A$400 = US$200，超出 US$100，3% = US$3
    const state = user({
      enrolledCampaignIds: ["boc-visa-monthly-3pct"],
      usage: { "boc-visa-monthly-3pct": { spent: { 月: usd(1400) } } },
    });
    const monthly = line(
      run("boc-zhuojun-visa-aud", spend(400), state),
      "boc-visa-monthly-3pct",
    );
    assert.deepEqual(monthly.amount, usd(3));
  });

  test("首笔返最高 US$5：这笔只有 A$6（US$3），就只返 US$3", () => {
    const state = user({ enrolledCampaignIds: ["boc-visa-applepay-first"] });
    assert.deepEqual(
      line(
        run("boc-zhuojun-visa-aud", spend(6), state),
        "boc-visa-applepay-first",
      ).amount,
      usd(3),
    );
    assert.deepEqual(
      line(
        run("boc-zhuojun-visa-aud", spend(58), state),
        "boc-visa-applepay-first",
      ).amount,
      usd(5),
    );
  });

  test("满额返：单笔不到 ¥25,000 不返，到了返 ¥500", () => {
    const state = user({ enrolledCampaignIds: ["ccb-study-tuition-500"] });
    const below = run(
      "ccb-study-visa-platinum",
      spend(4000, { category: "教育" }),
      state,
    ); // ¥20,000
    const above = run(
      "ccb-study-visa-platinum",
      spend(6000, { category: "教育" }),
      state,
    ); // ¥30,000
    assert.equal(line(below, "ccb-study-tuition-500").status, "未达门槛");
    assert.deepEqual(line(above, "ccb-study-tuition-500").amount, cny(500));
  });

  test("中行写明不能自行认定叠加：线下 3% 和 1% 都报了，只算 3%", () => {
    const state = user({
      enrolledCampaignIds: ["boc-visa-offline-3pct", "boc-zhuojun-1pct"],
    });
    const option = run("boc-zhuojun-visa-aud", spend(100), state);
    assert.deepEqual(option.saving, cny(15)); // US$1.50，1% 的 ¥5 不算
    const blocked = line(option, "boc-zhuojun-1pct");
    assert.equal(blocked.status, "不可叠加");
    assert.ok(blocked.reasons.some((r) => r.includes("不允许和其他活动叠加")));
  });

  test("纽币消费（B14）：在新西兰吃饭 NZ$60，建行按人民币入账算 5% + 1%", () => {
    // NZ$60 = A$48 = ¥240；5% 是 ¥12，1% 是 ¥2.40，一共 ¥14.40
    const option = run(
      "ccb-study-visa-platinum",
      {
        ...spend(0, { category: "餐饮", region: "新西兰" }),
        amount: { amount: 6000, currency: "NZD" },
      },
      enrolledDining,
    );
    assert.deepEqual(option.posted, cny(240));
    assert.deepEqual(option.saving, cny(14.4));
  });

  test("工行留学卡交学费：满额返 US$100 和 1% 一起拿（1% 每周最多 ¥50）", () => {
    // A$12,000 = US$6,000，满 US$5,000 返 US$100 = ¥1,000；1% 是 ¥600，被每周 ¥50 截住
    const option = run(
      "icbc-study-visa-gold",
      spend(12000, { category: "教育" }),
      user(),
    );
    assert.deepEqual(option.saving, cny(1050));
    assert.equal(option.rewards.length, 2);
  });

  test("过期活动一律不参与：2027 年初所有活动都结束了", () => {
    const option = run(
      "ccb-study-visa-platinum",
      spend(100, { category: "超市", date: "2027-01-05" }),
      enrolledDining,
    );
    assert.equal(option.rewards.length + option.others.length, 0);
    assert.deepEqual(option.saving, cny(0));
  });

  test("入账方式、手续费没确认的卡：照样算，但带上提醒", () => {
    const option = run("ccb-muse-visa", spend(100), user());
    assert.equal(option.fxFee, null);
    assert.ok(option.warnings.some((w) => w.includes("入账方式未确认")));
    assert.ok(option.warnings.some((w) => w.includes("货币转换费率未确认")));
  });
});

describe("几张卡一起比", () => {
  // 项目主人的三张卡和已报名的活动（和 data/mock/cards.ts 一致）
  const mine = user({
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
  });

  test("Coles 付 A$58：建行第一，中行第二，工行第三", () => {
    // 建行 ¥290 × (5% + 1%) = ¥14.50 + ¥2.90 = ¥17.40
    // 中行 线下 3%：US$29 × 3% = US$0.87 = ¥8.70；卓隽 1% 是 ¥2.90，中行不叠加，只算 ¥8.70
    // 工行 ¥290 × 2% = ¥5.80
    const result = recommend(
      spend(58, { merchant: "Coles", category: "超市" }),
      mine,
      library,
      fx,
    );
    assert.deepEqual(
      result.options.map((o) => [o.cardId, o.saving.amount]),
      [
        ["ccb-study-visa-platinum", 1740],
        ["boc-zhuojun-visa-aud", 870],
        ["icbc-travel-visa-gold", 580],
      ],
    );
    assert.equal(result.best?.method, "Apple Pay");
  });

  test("报名提示：中行再报 Apple Pay 首笔返，这笔能比建行多省 ¥32.60", () => {
    // 中行不叠加，报名后取最多的一条：首笔返 US$5 = ¥50，比建行 ¥17.40 多 ¥32.60
    const result = recommend(
      spend(58, { merchant: "Coles", category: "超市" }),
      mine,
      library,
      fx,
    );
    assert.equal(result.enrollTip?.cardId, "boc-zhuojun-visa-aud");
    assert.deepEqual(
      result.enrollTip?.campaigns.map((c) => c.campaignId),
      ["boc-visa-applepay-first"],
    );
    assert.deepEqual(result.enrollTip?.extra, cny(32.6));
  });

  test("同样输入，结果永远一样", () => {
    const query = spend(58, { merchant: "Coles", category: "超市" });
    assert.deepEqual(
      recommend(query, mine, library, fx),
      recommend(query, mine, library, fx),
    );
  });
});
