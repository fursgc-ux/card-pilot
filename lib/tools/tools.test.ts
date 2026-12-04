// 工具层（第 6 步重构第 2 小步）。运行：npm test
// 工具不调主模型；比价工具里的子 Agent 用假模型，不花钱。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { lookupCategory } from "../merchant-categories";
import { merchantNotes } from "../merchants";
import {
  campaignRules,
  cardProgress,
  comparePrices,
  recommendCard,
  type ToolContext,
} from "./index";

const ctx = (userText: string): ToolContext => ({
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: "2026-12-05",
  userText,
});

describe("常见商户类别表", () => {
  test("包含名字或别名就对得上，取最长的那条；太短的别名要整个对上", () => {
    assert.equal(lookupCategory("Coles Docklands")?.category, "超市");
    assert.equal(lookupCategory("Woolies")?.category, "超市");
    assert.equal(lookupCategory("JB Hi-Fi Melbourne")?.category, "电子产品");
    assert.equal(lookupCategory("JB")?.category, "电子产品");
    assert.equal(lookupCategory("Apple Store Chadstone")?.name, "Apple");
    // 刻意不收 Uber：免得把 Uber Eats 当成交通
    assert.equal(lookupCategory("Uber Eats"), undefined);
    assert.equal(lookupCategory("某家小店"), undefined);
  });
});

describe("算哪张卡最省（recommend_card）", () => {
  const coles = {
    merchant: "Coles",
    amount: 58,
    channel: "线下" as const,
    category: "超市" as const,
  };

  test("Coles A$58 门店：建行，结果确定，同样输入两次一模一样", () => {
    const first = recommendCard(coles, ctx("Coles 58 刀刷哪张"));
    const again = recommendCard(coles, ctx("Coles 58 刀刷哪张"));
    assert.equal(first.card?.kind, "daily");
    assert.equal(
      first.card?.kind === "daily" && first.card.cardId,
      "ccb-study-visa-platinum",
    );
    assert.deepEqual(first, again);
    assert.deepEqual(first.checks, []);
  });

  test("B27 金额不在用户的话里：当作没说，先给门店、网上的首选，说清还缺金额", () => {
    const out = recommendCard(
      { merchant: "Officeworks", amount: 600, channel: "线下" },
      ctx("在 Officeworks 门店刷哪张"),
    );
    assert.deepEqual(out.checks, ["金额 600 不在用户说过的话里，当作没说"]);
    assert.equal(out.card?.kind, "big_purchase");
    assert.equal(out.facts.at(-1), "还缺：这笔大概多少钱");
  });

  test('用户说的是"1.5k"，模型填 1500：认得出来，照常算', () => {
    const out = recommendCard(
      {
        merchant: "Harvey Norman",
        amount: 1500,
        channel: "线下",
        planned: true,
      },
      ctx("想去 Harvey Norman 门店买个电视，1.5k 左右"),
    );
    assert.deepEqual(out.checks, []);
    assert.equal(out.card?.kind, "big_purchase");
  });

  test('常见商户的类别以商户表为准：JB Hi-Fi 不是"购物"', () => {
    const out = recommendCard(
      { merchant: "JB Hi-Fi", amount: 199, channel: "线下", category: "购物" },
      ctx("JB Hi-Fi 买个耳机 199"),
    );
    assert.deepEqual(out.checks, [
      'JB Hi-Fi 按常见商户表算作"电子产品"，不是"购物"',
    ]);
  });

  test("B44 大额、没说在哪付：模型自己填的渠道当作没说，两种都列首选，再给两个按钮", () => {
    const out = recommendCard(
      {
        merchant: "Apple",
        category: "电子产品",
        planned: true,
        channel: "线上",
      },
      ctx("iPhone 17 Pro 刷哪张卡"),
    );
    assert.deepEqual(out.checks, [
      '用户没说在门店还是网上付，"线上"当作没说，先给门店、网上两种方案',
    ]);
    assert.ok(out.facts.some((f) => f.startsWith("门店付首选")));
    assert.ok(out.facts.some((f) => f.startsWith("网上付首选")));
    assert.deepEqual(out.quickReplies, ["门店付", "网上付"]);
  });

  test("B44 用户说了网上买：照用；日常小额有金额，按门店付的默认照用", () => {
    const online = recommendCard(
      {
        merchant: "Apple",
        category: "电子产品",
        planned: true,
        channel: "线上",
      },
      ctx("iPhone 17 Pro 刷哪张卡\n网上付"),
    );
    assert.deepEqual(online.checks, []);
    assert.ok(!online.facts.some((f) => f.startsWith("门店付首选")));
    assert.equal(online.quickReplies, undefined);
    const coles = recommendCard(
      { merchant: "Coles", amount: 58, channel: "线下" },
      ctx("Coles 58"),
    );
    assert.deepEqual(coles.checks, []);
    assert.equal(coles.card?.kind, "daily");
  });

  test("不知道门店还是网上付：不猜，两种都列首选", () => {
    const out = recommendCard(
      { merchant: "Kmart", amount: 15 },
      ctx("去 Kmart 买个衣架，15 澳"),
    );
    assert.equal(out.card?.kind, "big_purchase");
    assert.equal(out.facts.at(-1), "还缺：在门店付还是网上付");
  });
});

describe("查卡库（card_progress、campaign_rules）", () => {
  test("不认识的活动 id：告诉模型有哪些可选，让它自己改", () => {
    const out = cardProgress(
      { campaignIds: ["boc-3pct"] },
      ctx("中行 3% 还剩多少"),
    );
    assert.match(
      out.checks[0],
      /^没有这些活动：boc-3pct。用户的卡现在能参加的活动 id：/,
    );
    assert.match(out.checks[0], /boc-visa-offline-3pct/);
  });

  test("查进度：本期额度还剩多少由代码算", () => {
    const out = cardProgress(
      { campaignIds: ["boc-visa-offline-3pct"] },
      ctx("中行 3% 还剩多少"),
    );
    assert.ok(out.facts.some((f) => f.includes("还剩")));
    assert.ok(out.sources?.length);
  });

  test("B34 问两个中行活动：代码写明不能同一笔一起拿", () => {
    const out = campaignRules(
      { campaignIds: ["boc-visa-offline-3pct", "boc-visa-applepay-first"] },
      ctx("中行 3% 和 Apple Pay 首笔返能一起拿吗"),
    );
    assert.ok(
      out.facts.some(
        (f) =>
          f.includes("中行 Visa 境外线下笔笔 3% 消费金和Apple Pay 首笔返") &&
          f.includes("不能同一笔一起拿"),
      ),
    );
  });

  test("只说了卡：每个活动一句总览", () => {
    const out = campaignRules(
      { cardIds: ["ccb-study-visa-platinum"] },
      ctx("建行那张有哪些活动"),
    );
    assert.equal(out.facts.length, 3);
  });
});

describe("联网比价（compare_prices，子 Agent 用假模型）", () => {
  const usage = {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 20, text: 20, reasoning: 0 },
  };
  type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
  type StreamPart =
    StreamResult["stream"] extends ReadableStream<infer P> ? P : never;
  // 子 Agent 的假模型：给一个搜索来源，再列出价格行
  const searched = (text: string): StreamResult => ({
    stream: convertArrayToReadableStream<StreamPart>([
      { type: "stream-start", warnings: [] },
      {
        type: "source",
        sourceType: "url",
        id: "s1",
        url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x",
        title: "jbhifi.com.au",
      },
      { type: "text-start", id: "t" },
      { type: "text-delta", id: "t", delta: text },
      { type: "text-end", id: "t" },
      {
        type: "finish",
        finishReason: { unified: "stop", raw: undefined },
        usage,
      },
    ]),
  });

  test("交回比价卡和几行事实，主对话不用看搜索结果原文", async () => {
    const progress: string[] = [];
    const out = await comparePrices(
      { request: "AirPods Pro 3，JB Hi-Fi 网上买" },
      ctx("想买 AirPods Pro 3，在哪买最便宜？"),
      (t) => progress.push(t),
      {
        model: new MockLanguageModelV4({
          doStream: [searched("价格｜JB Hi-Fi｜AirPods Pro 3｜A$285\n")],
        }),
      },
    );
    assert.equal(out.card?.kind, "agent_compare");
    // 网上能不能用 Apple Pay 不确定，按网页填卡算
    assert.match(
      out.facts[0],
      /^比价：JB Hi-Fi AirPods Pro 3 标价 A\$285\.00，到手约 ¥[\d,.]+，最省用.+（网上付，网页填卡），省 ¥[\d.]+；价格来自 jbhifi\.com\.au，需核实$/,
    );
    assert.deepEqual(progress, [
      "网页搜完了，正在整理各家价格…",
      "查到 JB Hi-Fi A$285，正在算哪张卡最省…",
    ]);
  });

  test("商家不在常见商户表里：按主 Agent 传来的类别算", async () => {
    const out = await comparePrices(
      { request: "AirPods Pro 3", category: "电子产品" },
      ctx("AirPods Pro 3 在哪买便宜"),
      undefined,
      {
        model: new MockLanguageModelV4({
          doStream: [searched("价格｜Mwave｜AirPods Pro 3｜A$381.76\n")],
        }),
      },
    );
    const card = out.card as { unsourced: { quote: { category?: string } }[] };
    assert.equal(card.unsourced[0].quote.category, "电子产品");
  });

  test("子 Agent 出错：照实告诉主对话没查到，不中断", async () => {
    const out = await comparePrices(
      { request: "MacBook Air" },
      ctx("MacBook Air 哪家便宜"),
      undefined,
      {
        model: new MockLanguageModelV4({
          doStream: async () => {
            throw new Error("服务暂时不可用");
          },
        }),
        timeoutMs: 5_000,
      },
    );
    assert.equal(out.card, null);
    assert.match(out.facts[0], /^联网比价这次没查到价格（出错，用了 \d+ 秒）$/);
  });
});
