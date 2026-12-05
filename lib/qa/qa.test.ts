// 查进度、问规则的事实（第 4b 步写的，现在给对话版的 card_progress、campaign_rules 工具用）。运行：npm test

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import type { UserState } from "../recommend/types";
import { buildCatalog, pairFacts, progressFacts, ruleFacts } from "./facts";

const library = { cards, campaigns };
const date = "2026-12-05";
const user = (extra: Partial<UserState> = {}): UserState => ({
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
  ...extra,
});
const entry = (u: UserState, id: string) =>
  buildCatalog(u, library, date).campaigns.find((e) => e.campaign.id === id)!;

describe("清单", () => {
  test("只列用户自己的卡和这些卡当天能参加的活动", () => {
    const catalog = buildCatalog(user(), library, date);
    assert.deepEqual(
      catalog.cards.map((c) => c.id),
      [
        "icbc-travel-visa-gold",
        "ccb-study-visa-platinum",
        "boc-zhuojun-visa-aud",
      ],
    );
    const ids = catalog.campaigns.map((e) => e.campaign.id);
    assert.ok(ids.includes("boc-visa-offline-3pct")); // 中行的银行活动拼到了卓隽卡上
    assert.ok(!ids.includes("cmb-visa-applepay-1pct")); // 招行卡不是用户的
  });

  test("活动全部过期后，清单里没有活动", () => {
    assert.equal(
      buildCatalog(user(), library, "2027-01-05").campaigns.length,
      0,
    );
  });
});

describe("查进度", () => {
  test("建行 5% 每月上限 ¥100，本月已返 ¥13.63：还剩 ¥86.37", () => {
    const u = user({
      usage: {
        "ccb-study-dining-5pct": {
          earned: { 月: { amount: 1363, currency: "CNY" } },
        },
      },
    });
    const facts = progressFacts(
      entry(u, "ccb-study-dining-5pct"),
      u,
      fallbackFx,
    ).join("\n");
    assert.match(facts, /本月最多返 ¥100\.00，已返 ¥13\.63，还剩 ¥86\.37/);
    assert.match(facts, /需要报名，你已经报了/);
  });

  test("中行线下 3% 每月 US$30，已返 US$30：额度已用完", () => {
    const u = user({
      usage: {
        "boc-visa-offline-3pct": {
          earned: { 月: { amount: 3000, currency: "USD" } },
        },
      },
    });
    assert.match(
      progressFacts(entry(u, "boc-visa-offline-3pct"), u, fallbackFx).join(
        "\n",
      ),
      /额度已用完/,
    );
  });

  test("超额返：本月已刷 US$1,200，门槛 US$1,500，还差 US$300", () => {
    const u = user({
      usage: {
        "boc-visa-monthly-3pct": {
          spent: { 月: { amount: 120000, currency: "USD" } },
        },
      },
    });
    assert.match(
      progressFacts(entry(u, "boc-visa-monthly-3pct"), u, fallbackFx).join(
        "\n",
      ),
      /还差 US\$300\.00/,
    );
  });

  test("没有上限的活动：说清楚不会用完", () => {
    assert.match(
      progressFacts(entry(user(), "boc-zhuojun-1pct"), user(), fallbackFx).join(
        "\n",
      ),
      /没有上限/,
    );
  });
});

describe("问规则", () => {
  test("报名：需要且没报、需要且报了、官方没写清楚，三种说法", () => {
    const u = user();
    // 没报的活动，卡库里记了 App 里的活动页面就一起给出，模型说"去哪报名"有据可查
    assert.match(
      ruleFacts(entry(u, "ccb-study-tuition-500"), u).join("\n"),
      /需要报名，你还没报；活动页面在：中国建设银行 App/,
    );
    assert.match(
      ruleFacts(entry(u, "ccb-study-dining-5pct"), u).join("\n"),
      /需要报名，你已经报了/,
    );
    assert.match(
      ruleFacts(entry(u, "icbc-travel-gold-2pct"), u).join("\n"),
      /官方说明没写清楚/,
    );
  });

  test("叠加：中行的 3% 和 1% 不能一起拿，建行的 5% 和 1% 能", () => {
    const u = user();
    const boc = pairFacts([
      entry(u, "boc-visa-offline-3pct"),
      entry(u, "boc-zhuojun-1pct"),
    ]).join("\n");
    const ccb = pairFacts([
      entry(u, "ccb-study-dining-5pct"),
      entry(u, "ccb-changxiang-1pct"),
    ]).join("\n");
    assert.match(boc, /不能同一笔一起拿/);
    assert.match(ccb, /可以同一笔一起拿/);
  });

  test("不同卡上的两个活动不比较能不能叠加（本来就不会同一笔一起拿）", () => {
    const u = user();
    assert.deepEqual(
      pairFacts([
        entry(u, "ccb-study-dining-5pct"),
        entry(u, "boc-zhuojun-1pct"),
      ]),
      [],
    );
  });
});
