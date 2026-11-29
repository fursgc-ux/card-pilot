// 结论卡（第 5 步）：规则结果 → 页面卡片；点击记录接口的校验。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { POST as logEvent } from "../../app/api/events/route";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { merchantNotes } from "../merchants";
import { recommend } from "../recommend/engine";
import type { SpendQuery, UserState } from "../recommend/types";
import { checkNumbers } from "./check-numbers";
import { templateAnswer } from "./facts";
import {
  cardText,
  planText,
  toDailyAnswer,
  toPlanAnswer,
  whySecond,
} from "./view";

const library = { cards, campaigns, merchantNotes };
const user: UserState = {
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
};
const coles = (date = "2026-12-05"): SpendQuery => ({
  amount: { amount: 5800, currency: "AUD" },
  merchant: "Coles",
  category: "超市",
  region: "澳大利亚",
  channel: "线下",
  applePayAccepted: true,
  date,
});

describe("结论卡", () => {
  test("Coles A$58：建行，5% + 1%，第二选择中行，数字都是代码算的", () => {
    const rec = recommend(coles(), user, library, fallbackFx);
    const card = toDailyAnswer(rec, library)!;
    assert.equal(card.cardId, "ccb-study-visa-platinum");
    assert.equal(card.paymentMethod, "Apple Pay");
    assert.deepEqual(card.expectedSaving, rec.best!.saving);
    assert.match(card.savingNote, /5%.*\+.*1%/);
    assert.equal(card.quotaLines.length, 2); // 两个活动各一行"这笔之后本期还剩"
    assert.equal(card.alternative?.cardId, "boc-zhuojun-visa-aud");
    const diff = rec.best!.saving.amount - rec.alternative!.saving.amount;
    assert.match(
      card.alternative!.reason,
      new RegExp(`¥${(diff / 100).toFixed(2)}`),
    );
  });

  test("交给裁判的卡片文字：卡、省多少、提醒、备选都在里面", () => {
    const card = toDailyAnswer(
      recommend(coles(), user, library, fallbackFx),
      library,
    )!;
    const text = cardText(card);
    assert.match(text, new RegExp(card.card));
    assert.match(text, /提醒：报名/);
    assert.match(text, /备选：/);
  });

  test("报名提示放在提醒的第一条", () => {
    const card = toDailyAnswer(
      recommend(coles(), user, library, fallbackFx),
      library,
    )!;
    assert.match(card.notes[0], /^报名.*能多省 ¥/);
    assert.ok(card.notes.length <= 3);
  });

  test("省不了钱（活动都过期）：不画推荐卡（B22）", () => {
    assert.equal(
      toDailyAnswer(
        recommend(coles("2027-01-05"), user, library, fallbackFx),
        library,
      ),
      null,
    );
  });
});

describe("点击记录接口", () => {
  const post = (body: unknown) =>
    logEvent(
      new Request("http://localhost/api/events", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    );

  test("格式对：记进日志，返回 204", async () => {
    const original = console.log;
    const logged: unknown[][] = [];
    console.log = (...args: unknown[]) => void logged.push(args);
    try {
      const response = await post({
        event: "就用这张",
        cardId: "ccb-study-visa-platinum",
        alternativeCardId: null,
        merchant: "Coles",
      });
      assert.equal(response.status, 204);
      assert.equal(logged.length, 1);
    } finally {
      console.log = original;
    }
  });

  test("事件名不对、卡 id 里混了奇怪的字符：拒收", async () => {
    assert.equal(
      (await post({ event: "删库", cardId: "ccb-study-visa-platinum" })).status,
      400,
    );
    assert.equal(
      (await post({ event: "换一张", cardId: "4123 4567 8901 2345" })).status,
      400,
    );
  });
});

describe("B24 省不了钱时的数字核对和模板", () => {
  test('模型说"省 ¥0.00"不算编数字', () => {
    assert.equal(
      checkNumbers("刷哪张都省 ¥0.00。", ["这笔刷哪张都没有返现"]).ok,
      true,
    );
  });

  test('活动都过期时，兜底模板也说清楚"活动都已结束"', () => {
    const text = templateAnswer(
      recommend(coles("2027-01-05"), user, library, fallbackFx),
      library,
    );
    assert.match(text, /都没有进行中的活动/);
  });
});

describe("B26 为什么不是平时那张", () => {
  const nearCap: UserState = {
    ...user,
    usage: {
      "ccb-study-dining-5pct": {
        earned: { 月: { amount: 9500, currency: "CNY" } },
      },
    },
  };
  const woolworths: SpendQuery = {
    ...coles(),
    amount: { amount: 8000, currency: "AUD" },
    merchant: "Woolworths",
  };

  test("建行 5% 本月只剩 ¥5：推荐换成中行，卡片第一条提醒说清原因", () => {
    const rec = recommend(woolworths, nearCap, library, fallbackFx);
    assert.equal(rec.best?.cardId, "boc-zhuojun-visa-aud");
    const card = toDailyAnswer(rec, library)!;
    assert.match(
      card.notes[0],
      /畅享留学白金卡平时更划算，但.*只剩 ¥5\.00，所以这笔换了一张/,
    );
  });

  test("额度充足时不说这句", () => {
    assert.equal(
      whySecond(recommend(woolworths, user, library, fallbackFx), library),
      null,
    );
  });

  test('只是被"每笔最多返"截住（不是额度快用完）：不算"平时更划算"', () => {
    const big: SpendQuery = {
      ...coles(),
      amount: { amount: 200000, currency: "AUD" },
    }; // A$2,000，建行 5% 每笔最多 ¥50
    const rec = recommend(big, user, library, fallbackFx);
    const line = [
      ...(rec.alternative?.rewards ?? []),
      ...(rec.best?.rewards ?? []),
    ].find((l) => l.campaignId === "ccb-study-dining-5pct");
    assert.equal(line?.uncappedCny, undefined);
  });
});

describe("大额方案卡（第 5 步选型 A）", () => {
  const iphone: SpendQuery = {
    amount: { amount: 199900, currency: "AUD" },
    merchant: "Officeworks",
    category: "电子产品",
    region: "澳大利亚",
    channel: "线下",
    applePayAccepted: true,
    date: "2026-12-05",
  };

  test("A$1,999 在 Officeworks 门店买：建议中行，清单里有结算币种和附加费两项检查", () => {
    const plan = toPlanAnswer(
      recommend(iphone, user, library, fallbackFx),
      library,
    );
    assert.equal(plan.kind, "big_purchase");
    assert.match(plan.title, /A\$1,999\.00 的省钱方案/);
    assert.match(plan.cardBenefits[0].title, /长城卓隽留学卡/);
    assert.ok(plan.plan.some((step) => /选澳元/.test(step)));
    assert.ok(plan.plan.some((step) => /附加费/.test(step)));
    assert.deepEqual(plan.externalDeals, []); // 外部比价第 6 步做
  });

  test("省不了钱也给清单，不推荐某张卡", () => {
    const plan = toPlanAnswer(
      recommend({ ...iphone, date: "2027-01-05" }, user, library, fallbackFx),
      library,
    );
    assert.equal(plan.cardBenefits[0].title, "这笔没有能拿的返现活动");
    assert.ok(!plan.plan.some((step) => /付款$/.test(step)));
  });

  test("交给裁判的方案卡文字包含清单", () => {
    const text = planText(
      toPlanAnswer(recommend(iphone, user, library, fallbackFx), library),
    );
    assert.match(text, /1\. /);
    assert.match(text, /附加费/);
  });
});
