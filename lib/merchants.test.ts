// 商户备注表：Costco 这类"类别码可能不算超市"的商户，推荐照常算，但要提醒用户。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns, cards } from "./cards";
import { fallbackFx } from "./fx";
import { findMerchantNote, merchantNotes } from "./merchants";
import { recommend } from "./recommend/engine";
import type { SpendQuery, UserState } from "./recommend/types";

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

const spend = (merchant: string): SpendQuery => ({
  amount: { amount: 15000, currency: "AUD" },
  merchant,
  category: "超市",
  region: "澳大利亚",
  channel: "线下",
  applePayAccepted: true,
  date: "2026-12-05",
});

const ccbWarnings = (merchant: string, withNotes: boolean) => {
  const library = withNotes
    ? { cards, campaigns, merchantNotes }
    : { cards, campaigns };
  const rec = recommend(spend(merchant), user, library, fallbackFx);
  return rec.options.find((o) => o.cardId === "ccb-study-visa-platinum")!;
};

describe("商户备注表", () => {
  test("名字或别名包含在用户说的商户名里就能找到，大小写不论", () => {
    assert.equal(
      findMerchantNote(merchantNotes, "costco docklands")?.name,
      "Costco",
    );
    assert.equal(findMerchantNote(merchantNotes, "开市客")?.name, "Costco");
    assert.equal(findMerchantNote(merchantNotes, "Coles"), undefined);
    assert.equal(findMerchantNote(merchantNotes, undefined), undefined);
  });

  test("Costco 按超市算：建行 5% 照常算进去，但提醒可能拿不到", () => {
    const option = ccbWarnings("Costco", true);
    assert.ok(
      option.rewards.some((r) => r.campaignId === "ccb-study-dining-5pct"),
    );
    assert.ok(
      option.warnings.some(
        (w) => w.includes("仓储会员店") && w.includes("可能拿不到"),
      ),
    );
  });

  test("普通超市不提醒；不传备注表也不提醒", () => {
    assert.ok(
      !ccbWarnings("Coles", true).warnings.some((w) =>
        w.includes("可能拿不到"),
      ),
    );
    assert.ok(
      !ccbWarnings("Costco", false).warnings.some((w) =>
        w.includes("可能拿不到"),
      ),
    );
  });

  test("不限商户的活动（如 1% 笔笔返）不受影响：只提醒一次，针对 5% 那条", () => {
    const notes = ccbWarnings("Costco", true).warnings.filter((w) =>
      w.includes("可能拿不到"),
    );
    assert.equal(notes.length, 1);
  });
});
