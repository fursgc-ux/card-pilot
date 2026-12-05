// 工具层（第 6 步重构第 2 小步）。运行：npm test
// 工具不调主模型；比价工具里的子 Agent 用假模型，不花钱。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { demoSearchModel } from "../chat/demo-model";
import { shoppingAsked, whereToBuyAsked } from "./shopping";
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
  claimFacts,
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

  test("B53 用户点名的商户只能网上付：大额也直接按网上付算，不再问门店还是网上", () => {
    const said = "这周要通过 Flywire 交 6000 刀房租";
    const flywire = {
      merchant: "Flywire",
      amount: 6000,
      category: "留学租房" as const,
      planned: true,
      onlineOnly: true,
    };
    // 模型没填渠道：代码按网上付算，告诉模型一声
    const noChannel = recommendCard(flywire, ctx(said));
    assert.deepEqual(noChannel.checks, ["Flywire 只能在网上付，按网上付算"]);
    assert.equal(noChannel.card?.kind, "big_purchase");
    assert.equal(noChannel.quickReplies, undefined);
    assert.ok(!noChannel.facts.some((f) => f.startsWith("还缺")));
    // 模型填了线上：照用，不再被 B44 的检查清掉
    const online = recommendCard({ ...flywire, channel: "线上" }, ctx(said));
    assert.deepEqual(online.checks, []);
    assert.deepEqual(online.facts, noChannel.facts);
  });

  test("B53 商户表里标了只能网上付的（Amazon）：模型没说也按网上付", () => {
    const out = recommendCard(
      { merchant: "Amazon", amount: 900, category: "购物", planned: true },
      ctx("Amazon 上买个 900 刀的显示器刷哪张"),
    );
    assert.deepEqual(out.checks, ["Amazon 只能在网上付，按网上付算"]);
    assert.equal(out.quickReplies, undefined);
  });

  test("B53 只能网上付的判断有边界：商户不是用户说的、或表里写着有门店，都不算，还是先问", () => {
    // 用户没点名商户，模型自己补了一家网店
    const invented = recommendCard(
      {
        merchant: "Temu",
        category: "购物",
        planned: true,
        channel: "线上",
        onlineOnly: true,
      },
      ctx("想买个扫地机器人刷哪张"),
    );
    assert.deepEqual(invented.quickReplies, ["门店付", "网上付"]);
    // Apple 有门店：商户表为准，模型说只能网上付也不算（B44 照旧）
    const apple = recommendCard(
      {
        merchant: "Apple",
        category: "电子产品",
        planned: true,
        channel: "线上",
        onlineOnly: true,
      },
      ctx("在 Apple 买 iPhone 17 Pro 刷哪张"),
    );
    assert.deepEqual(apple.quickReplies, ["门店付", "网上付"]);
  });

  test("PRD F2 已经付了、今天有同一笔记录：说记上了、返多少、额度还剩多少，不再推荐", () => {
    const today = [
      {
        cardId: "ccb-study-visa-platinum",
        amount: { amount: 5800, currency: "AUD" as const },
        merchant: "Coles",
        auto: true,
        waiting: false,
        cashback: "预计返 ¥15.93",
        quota: [
          "境外餐饮商超笔笔 5% 返现：本月已返 ¥13.66，每月上限 ¥100.00，还剩 ¥86.34",
        ],
      },
    ];
    const paid = recommendCard(
      { merchant: "Coles", amount: 58, channel: "线下", paid: true },
      { ...ctx("刚刚在 Coles 刷了 58"), paidToday: today },
    );
    assert.equal(paid.card, null);
    assert.equal(
      paid.facts[0],
      "这笔 A$58.00 已经自动记上了（畅享留学白金卡，Coles）",
    );
    assert.equal(paid.facts[1], "这笔的返现：预计返 ¥15.93");
    assert.match(paid.facts[2], /还剩 ¥86\.34$/);
    // 金额对不上、又没接交易存储（MCP、评测）：照旧当成付款前在问
    const other = recommendCard(
      { merchant: "Coles", amount: 60, channel: "线下", paid: true },
      { ...ctx("刚刚在 Coles 刷了 60"), paidToday: today },
    );
    assert.equal(other.card?.kind, "daily");
  });

  test("PRD F2 已经付了、今天没找到：要求替用户记下；之前在对话里说过的，说还在等", async () => {
    const notePaid = async () => "noted" as const;
    const out = recommendCard(
      { merchant: "Coles", amount: 60, channel: "线下", paid: true },
      { ...ctx("刚刚在 Coles 刷了 60"), paidToday: [], notePaid },
    );
    assert.equal(out.card, null);
    assert.deepEqual(out.paidClaim, {
      amount: { amount: 6000, currency: "AUD" },
      merchant: "Coles",
    });
    assert.match(
      claimFacts("noted", out.paidClaim!).join("\n"),
      /已经替用户记下了这笔（Coles）：48 小时内等 Apple Pay 或银行短信对上/,
    );
    assert.match(claimFacts("failed", out.paidClaim!)[1], /手动补录/);

    const waiting = recommendCard(
      { amount: 60, channel: "线下", paid: true },
      {
        ...ctx("刚刚刷了 60"),
        notePaid,
        paidToday: [
          {
            cardId: null,
            amount: { amount: 6000, currency: "AUD" },
            merchant: "Coles",
            auto: false,
            waiting: true,
          },
        ],
      },
    );
    assert.equal(waiting.paidClaim, undefined);
    assert.match(waiting.facts[0], /之前在对话里说过，已经记下了，还在等/);
  });

  test("B51 购物咨询：价格交给联网比价去查，方案卡不再问多少钱", () => {
    const said = "给我妈想买个 coach 的包，怎么买比较合适";
    const out = recommendCard(
      { merchant: "Coach", category: "购物", planned: true },
      { ...ctx(said), userMessages: [said] },
    );
    assert.ok(out.facts.includes("还缺：在门店付还是网上付"));
    assert.ok(!out.facts.some((f) => f.includes("多少钱")));
    assert.ok(out.facts.some((f) => f.includes("各家价格我去网上查")));
  });

  test("B55 日常小额没说在哪付：模型没填也按门店付算，直接给结论，提醒模型说一句", () => {
    const out = recommendCard(
      { merchant: "Coles", amount: 120, category: "超市" },
      ctx("建行 5% 这个月还剩多少\n那这周在 Coles 买 120 刀用它够吗"),
    );
    assert.deepEqual(out.checks, [
      '用户没说在哪付，日常消费按门店付算，回答里说一句"按门店付算的"',
    ]);
    assert.equal(out.card?.kind, "daily");
    assert.equal(out.quickReplies, undefined);
  });

  test("大额、或者没说金额：不知道门店还是网上付就不猜，两种都列首选", () => {
    const planned = recommendCard(
      { merchant: "Harvey Norman", amount: 1500, planned: true },
      ctx("想在 Harvey Norman 买个电视，1500"),
    );
    assert.equal(planned.card?.kind, "big_purchase");
    assert.equal(planned.facts.at(-1), "还缺：在门店付还是网上付");
    const noAmount = recommendCard(
      { merchant: "Kmart" },
      ctx("去 Kmart 刷哪张"),
    );
    assert.equal(noAmount.card?.kind, "big_purchase");
    assert.deepEqual(noAmount.quickReplies, ["门店付", "网上付"]);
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

  test("B47 用户没问在哪买：不联网比价；接着上一句购物咨询问新商品照样比", () => {
    const asked = (...said: string[]) =>
      shoppingAsked({ ...ctx(said.join("\n")), userMessages: said });
    assert.equal(asked("想买 iPhone 17 Pro，大概 1999 澳，用哪张卡"), false);
    assert.equal(
      asked("想买 iPhone 17 Pro，大概 1999 澳", "去 Officeworks 店里买"),
      false,
    );
    assert.equal(asked("想买 AirPods Pro 3，在哪买最便宜"), true);
    assert.equal(asked("给我妈买个 coach 的包，怎么买比较合适"), true);
    assert.equal(
      asked("想买 AirPods Pro 3，在哪买最便宜", "那 Coach 的 Tabby 26 包呢"),
      true,
    );
    assert.equal(
      asked("Switch 2 哪里买便宜", "算了，先说 Woolworths 45 刀刷哪张"),
      false,
    );
  });

  test("B54 明确问去哪买、怎么买才强制比价：只看最新一句，问活动、买单、点按钮都不算", () => {
    const asked = (...said: string[]) =>
      whereToBuyAsked({ ...ctx(said.join("\n")), userMessages: said });
    assert.equal(asked("给我妈想买个 coach 的包，怎么买比较合适"), true);
    assert.equal(asked("想买 iPad Air，在哪里买最划算"), true);
    assert.equal(asked("Switch 2 哪里便宜"), true);
    assert.equal(asked("拍立得哪家卖得便宜"), true);
    assert.equal(asked("这个型号在哪能买到"), true);
    assert.equal(asked("想买 iPhone 17 Pro，用哪张卡"), false);
    assert.equal(asked("哪家银行的卡划算"), false);
    assert.equal(asked("中行 3% 这个优惠还剩多少"), false);
    assert.equal(asked("中行 6% 在哪报名，报了是不是更便宜"), false);
    assert.equal(asked("这顿饭怎么买单最划算"), false);
    assert.equal(asked("想买 AirPods Pro 3，在哪买最便宜", "网上付"), false);
  });

  test("B47 没问在哪买就调比价：不联网，交回 skipped", async () => {
    const out = await comparePrices(
      { request: "iPhone 17 Pro" },
      {
        ...ctx("想买 iPhone 17 Pro，用哪张卡"),
        userMessages: ["想买 iPhone 17 Pro，用哪张卡"],
      },
      undefined,
      {
        model: new MockLanguageModelV4({
          doStream: async () => {
            throw new Error("不该联网");
          },
        }),
      },
    );
    assert.equal(out.skipped, true);
    assert.equal(out.card, null);
  });

  test("演示用的假搜索：三家演示商店都对得上出处，走真实的解析、算卡", async () => {
    const out = await comparePrices(
      { request: "Coach Tabby 26 包在哪买最便宜" },
      ctx("Coach Tabby 26 包在哪买最便宜"),
      undefined,
      { model: demoSearchModel({ fast: true }) },
    );
    const card = out.card as { rows: { merchant: string; product: string }[] };
    assert.deepEqual(card.rows.map((r) => r.merchant).sort(), [
      "Demo Shop A",
      "Demo Shop B",
      "Demo Shop C",
    ]);
    assert.match(card.rows[0].product, /（演示）Coach Tabby 26/);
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
