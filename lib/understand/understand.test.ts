// 红线拦截和"金额是不是用户说过的"这两项代码检查（对话版也在用）。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { amountsSaid } from "./ground";
import { screenInput } from "./guard";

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

describe("B27 金额必须在原话里出现过", () => {
  test("认得出各种说法：58、12.5、6 万、1.2k、1,999", () => {
    assert.deepEqual(amountsSaid("Coles 58 刀"), [58]);
    assert.deepEqual(amountsSaid("可颂 12.5"), [12.5]);
    assert.deepEqual(amountsSaid("酒店大概 6 万日元"), [60000]);
    assert.deepEqual(amountsSaid("预算 1.2k"), [1200]);
    assert.deepEqual(amountsSaid("学费 1,999"), [1999]);
  });
});
