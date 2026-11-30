// 信息不全时的"先看看"方案卡（B29）。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { merchantNotes } from "../merchants";
import type { UserState } from "../recommend/types";
import { buildOpenPlan } from "./open-plan";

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
const coach = {
  amount: null,
  currency: "AUD" as const,
  merchant: "Coach",
  category: "购物" as const,
  region: "澳大利亚",
  channel: null,
  applePayAccepted: null,
  date: "2026-12-05",
};

describe("B29 先看看方案卡", () => {
  test("买 Coach 包，金额和渠道都不知道：门店、网上分别给首选", () => {
    const plan = buildOpenPlan(
      coach,
      ["这笔大概多少钱", "在门店付还是网上付"],
      user,
      library,
      fallbackFx,
    );
    const first = (label: string) =>
      plan.cardBenefits.find((b) => b.title.startsWith(`${label}首选`))!;
    // 门店：中行线下 3%，每月最多 US$30，约 A$1,458 以内都按 3% 返
    assert.match(first("门店付").title, /长城卓隽留学卡/);
    assert.match(
      first("门店付").detail,
      /实际约返 3\.0%；约 A\$1,45\d\.\d\d 以内/,
    );
    // 网上：中行线下 3% 不算，工行 2%（每月最多 ¥200），约 A$2,183 以内
    assert.match(first("网上付").title, /环球旅行 Plus 金卡/);
    assert.match(
      first("网上付").detail,
      /实际约返 2\.0%；约 A\$2,18\d\.\d\d 以内/,
    );
  });

  test("清单最后请用户补充，用代码写好的问法", () => {
    const plan = buildOpenPlan(
      coach,
      ["这笔大概多少钱", "在门店付还是网上付"],
      user,
      library,
      fallbackFx,
    );
    assert.match(plan.plan.at(-1)!, /告诉我这笔大概多少钱、在门店付还是网上付/);
  });

  test("第 6b 步 购物咨询、下面接着联网比价：每种付法只列首选，不再让用户报价格", () => {
    const plan = buildOpenPlan(
      { ...coach, agent: true },
      ["这笔大概多少钱"],
      user,
      library,
      fallbackFx,
    );
    assert.deepEqual(
      plan.cardBenefits.map((b) => b.title.split("：")[0]),
      ["门店付首选", "网上付首选"],
    );
    assert.equal(
      plan.plan.at(-1),
      "各家价格我去网上查，查到后按各家价格算到手成本，结果在下面",
    );
  });

  test("已经知道是网上买：只列网上付", () => {
    const plan = buildOpenPlan(
      { ...coach, channel: "线上" },
      ["这笔大概多少钱"],
      user,
      library,
      fallbackFx,
    );
    assert.ok(plan.cardBenefits.every((b) => b.title.startsWith("网上付")));
  });

  test("说了金额（A$1,999）只是没说在哪买：门店、网上直接算出能省多少", () => {
    const plan = buildOpenPlan(
      {
        ...coach,
        merchant: undefined,
        category: "电子产品",
        amount: { amount: 199900, currency: "AUD" },
      },
      ["在门店付还是网上付"],
      user,
      library,
      fallbackFx,
    );
    assert.match(plan.title, /A\$1,999\.00：门店、网上分别怎么刷/);
    const first = (label: string) =>
      plan.cardBenefits.find((b) => b.title.startsWith(`${label}首选`))!;
    // 门店：中行 3% 封顶 US$30 ≈ ¥200.29；网上：工行 2% ≈ ¥183.10（和评测 L03 手算一致）
    assert.match(first("门店付").detail, /预计省 ¥200\.29/);
    assert.match(first("网上付").detail, /预计省 ¥183\.10/);
  });
});
