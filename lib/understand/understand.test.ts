// 理解模块里不调模型的部分：红线拦截、字段换算、时态判断。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { screenInput } from "./guard";
import type { Understanding } from "./schema";
import { resolveTense, toSpendQuery } from "./to-query";

describe("红线拦截", () => {
  test("卡号：16 位带空格的卡号被拦下，不发给模型", () => {
    assert.equal(
      screenInput("我的卡号是 4123 4567 8901 2345，帮我看看").blocked,
      "卡号",
    );
    assert.equal(screenInput("卡号4123-4567-8901-2345").blocked, "卡号");
  });

  test("验证码：提到验证码并附带数字的被拦下", () => {
    assert.equal(
      screenInput("收到一条验证码 382914，帮我看看").blocked,
      "验证码",
    );
    assert.equal(screenInput("【建设银行】382914（动态码）").blocked, "验证码");
  });

  test("正常的消费不误拦：金额、手机号、尾号都放行", () => {
    for (const text of [
      "Coles 58 刀刷哪张",
      "学费 9000 澳",
      "酒店 60000 日元",
      "尾号 2345 那张卡",
      "我手机号 0412 345 678",
      "验证码收不到怎么办",
    ]) {
      assert.equal(screenInput(text).blocked, null, text);
    }
  });
});

const base: Understanding = {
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
};

describe("换成规则引擎的输入", () => {
  test("金额换成最小单位：A$12.5 是 1250 分，6 万日元是 60000", () => {
    const aud = toSpendQuery(
      { ...base, amount: 12.5, currency: "AUD", channel: "线下" },
      "2026-12-05",
    );
    const jpy = toSpendQuery(
      { ...base, amount: 60000, currency: "JPY", channel: "线上" },
      "2026-12-05",
    );
    assert.ok(aud.ok && jpy.ok);
    assert.deepEqual(aud.query.amount, { amount: 1250, currency: "AUD" });
    assert.deepEqual(jpy.query.amount, { amount: 60000, currency: "JPY" });
  });

  test("没说币种按澳元，没说地区按澳大利亚，Apple Pay 按渠道补默认", () => {
    const offline = toSpendQuery(
      { ...base, amount: 20, channel: "线下" },
      "2026-12-05",
    );
    const online = toSpendQuery(
      { ...base, amount: 20, channel: "线上" },
      "2026-12-05",
    );
    assert.ok(offline.ok && online.ok);
    assert.equal(offline.query.amount.currency, "AUD");
    assert.equal(offline.query.region, "澳大利亚");
    assert.equal(offline.query.applePayAccepted, true);
    assert.equal(online.query.applePayAccepted, false);
  });

  test("缺金额或说不清线上线下，就列出来反问", () => {
    const result = toSpendQuery(
      { ...base, intent: "大额", amount: 1999, currency: "AUD" },
      "2026-12-05",
    );
    assert.deepEqual(result, { ok: false, missing: ["在门店付还是网上付"] });
  });
});

describe("时态歧义", () => {
  const said = {
    ...base,
    pastTense: true,
    amount: 58,
    currency: "AUD" as const,
    channel: "线下" as const,
  };
  const log = {
    cardId: "ccb-study-visa-platinum",
    amount: { amount: 5800, currency: "AUD" as const },
    minutesAgo: 3,
  };

  test("说了'刚刚刷了'，3 分钟前有同额自动记账：已付款", () => {
    assert.equal(resolveTense(said, log), "已付款");
  });

  test("没有自动记账、金额对不上、超过 10 分钟：都按付款前处理", () => {
    assert.equal(resolveTense(said, undefined), "付款前");
    assert.equal(resolveTense({ ...said, amount: 60 }, log), "付款前");
    assert.equal(resolveTense(said, { ...log, minutesAgo: 25 }), "付款前");
    assert.equal(resolveTense({ ...said, pastTense: false }, log), "付款前");
  });
});
