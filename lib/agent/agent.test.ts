// Agent 比价（第 6a 步；B42 后改成"Gemini 只搜索列价格 → 代码解析算卡"两步）。运行：npm test
// 不调真模型：用 AI SDK 的假模型吐出搜索来源和列好的行，检查我们这边的解析、整理和把关。
// 真模型的效果用 npm run eval:agent 在本机跑。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { formatMoney } from "../money";
import { merchantNotes } from "../merchants";
import { buildAgentAnswer, plainText, type AgentLog } from "./build";
import { parsePrice, parseSearchText } from "./parse";
import { priceQuote, quoteForModel } from "./quote";
import { runAgent } from "./run";
import { sitesFor, siteOf } from "./sources";
import type { PriceQuote } from "./types";

const library = { cards, campaigns, merchantNotes };
const ctx = {
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library,
  fx: fallbackFx,
  date: "2026-12-05",
};

const airpods: PriceQuote = {
  merchant: "JB Hi-Fi",
  product: "AirPods Pro 3",
  price: { amount: 28500, currency: "AUD" },
  category: "电子产品",
  channel: "线上",
  applePayAccepted: true,
};

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};
describe("一家报价怎么算", () => {
  test("AirPods 285 澳元：和技术验证时一样，工行金卡 Apple Pay 省 ¥26.10", () => {
    const r = priceQuote(airpods, ctx);
    assert.equal(r.best?.cardId, "icbc-travel-visa-gold");
    assert.equal(formatMoney(r.best!.saving), "¥26.10");
    // 285 × 4.58 = ¥1,305.30，减去省下的 ¥26.10
    assert.equal(formatMoney(r.priceCny), "¥1,305.30");
    assert.equal(formatMoney(r.netCost), "¥1,279.20");
  });

  test("交给模型的结果带上报名情况，提醒才有依据", () => {
    const out = quoteForModel(priceQuote(airpods, ctx), library);
    assert.deepEqual(out.最省那张算了哪些活动, [
      "境外消费 2% 返现（金卡）（要不要报名还没确认）",
    ]);
  });
});

describe("来源对不对得上商户", () => {
  test("Gemini 的跳转链接取标题里的网站名", () => {
    assert.equal(
      siteOf(
        "https://vertexaisearch.cloud.google.com/grounding-api-redirect/x",
        "jbhifi.com.au",
      ),
      "jbhifi.com.au",
    );
    assert.equal(siteOf("https://www.myer.com.au/p/abc"), "myer.com.au");
  });

  test("按域名里的名字比，第三方网站不算商家自己的出处", () => {
    const sources = [
      { site: "jbhifi.com.au", url: "" },
      { site: "apple.com", url: "" },
      { site: "appleinsider.com", url: "" },
      { site: "au.coach.com", url: "" },
    ];
    assert.deepEqual(sitesFor("JB Hi-Fi", sources), ["jbhifi.com.au"]);
    assert.deepEqual(sitesFor("Apple", sources), ["apple.com"]);
    assert.deepEqual(sitesFor("Apple Store", sources), ["apple.com"]);
    assert.deepEqual(sitesFor("Coach", sources), ["au.coach.com"]);
    // 第 6a 步评测：Coach 澳洲官网是 coachaustralia.com
    assert.deepEqual(
      sitesFor("Coach", [{ site: "coachaustralia.com", url: "" }]),
      ["coachaustralia.com"],
    );
    assert.deepEqual(sitesFor("Officeworks", sources), []);
    assert.deepEqual(sitesFor("苹果官网", sources), []);
  });
});

describe("整理成比价卡", () => {
  const officeworks: PriceQuote = {
    ...airpods,
    merchant: "Officeworks",
    price: { amount: 29900, currency: "AUD" },
  };
  const build = (log: AgentLog, text: string) =>
    buildAgentAnswer(
      {
        question: "AirPods Pro 3 哪家买便宜",
        log,
        sources: [{ site: "jbhifi.com.au", url: "" }],
        searchSuggestionHtml: null,
        text,
      },
      library,
      fallbackFx,
    );

  test("按到手成本排序；同一家查了两次以最后一次为准；没找到出处的标空", () => {
    const { answer } = build(
      {
        quotes: [
          priceQuote(
            { ...airpods, price: { amount: 30000, currency: "AUD" } },
            ctx,
          ),
          priceQuote(officeworks, ctx),
          priceQuote(airpods, ctx),
        ],
        deals: [],
      },
      "",
    );
    assert.deepEqual(
      answer.rows.map((r) => [r.merchant, formatMoney(r.price)]),
      [["JB Hi-Fi", "A$285.00"]],
    );
    assert.deepEqual(answer.rows[0].sources, ["jbhifi.com.au"]);
    // 没出处的不参与比较，单独列出
    assert.deepEqual(
      answer.unsourced.map((r) => r.merchant),
      ["Officeworks"],
    );
  });

  test("有出处的按到手成本排序", () => {
    const { answer } = buildAgentAnswer(
      {
        question: "AirPods Pro 3 哪家买便宜",
        log: {
          quotes: [priceQuote(officeworks, ctx), priceQuote(airpods, ctx)],
          deals: [],
        },
        sources: [
          { site: "officeworks.com.au", url: "" },
          { site: "jbhifi.com.au", url: "" },
        ],
        searchSuggestionHtml: null,
        text: "",
      },
      library,
      fallbackFx,
    );
    assert.deepEqual(
      answer.rows.map((r) => r.merchant),
      ["JB Hi-Fi", "Officeworks"],
    );
  });

  test("解释开头说的就是卡片第一名：保留，代码补一句哪家没参与比较", () => {
    const { answer } = build(
      {
        quotes: [priceQuote(airpods, ctx), priceQuote(officeworks, ctx)],
        deals: [],
      },
      "JB Hi-Fi 比 Officeworks 便宜，用工行金卡最省。",
    );
    assert.equal(answer.usedTemplate, false);
    assert.equal(
      answer.text,
      "JB Hi-Fi 比 Officeworks 便宜，用工行金卡最省。Officeworks 没查到网页出处，没参与比较。",
    );
  });

  test("解释开头说的是没出处的那家：和卡片对不上，换成模板", () => {
    const { answer } = build(
      {
        quotes: [priceQuote(airpods, ctx), priceQuote(officeworks, ctx)],
        deals: [],
      },
      "Officeworks 最便宜，其次是 JB Hi-Fi。",
    );
    assert.equal(answer.usedTemplate, true);
    assert.equal(
      answer.text,
      "JB Hi-Fi 标价 A$285.00，用工行 环球旅行 Plus 金卡（Apple Pay），到手约 ¥1,279.20。Officeworks 没查到网页出处，没参与比较。网上查到的价格要以商家页面为准。",
    );
  });

  test("一家出处都没有：不硬比", () => {
    const { answer } = buildAgentAnswer(
      {
        question: "Coach 包怎么买",
        log: { quotes: [priceQuote(airpods, ctx)], deals: [] },
        sources: [{ site: "elle.com.au", url: "" }],
        searchSuggestionHtml: null,
        text: "JB Hi-Fi 最便宜。",
      },
      library,
      fallbackFx,
    );
    assert.equal(answer.rows.length, 0);
    assert.equal(
      answer.text,
      "这次没在商家网页上查到确切价格，没法比。告诉我在哪家买、价格多少，我直接帮你算。",
    );
  });

  test("解释去掉 Markdown，数字都来自工具就照用", () => {
    const { answer } = build(
      { quotes: [priceQuote(airpods, ctx)], deals: [] },
      "JB Hi-Fi 用**工行金卡** Apple Pay 最省，到手约 ¥1,279.20。",
    );
    assert.equal(answer.usedTemplate, false);
    assert.equal(
      answer.text,
      "JB Hi-Fi 用工行金卡 Apple Pay 最省，到手约 ¥1,279.20。",
    );
  });

  test("解释里有工具没给过的数字，换成模板", () => {
    const { answer, numberCheck } = build(
      { quotes: [priceQuote(airpods, ctx)], deals: [] },
      "JB Hi-Fi 最省，能省 ¥30。",
    );
    assert.deepEqual(numberCheck.unknown, ["30"]);
    assert.equal(answer.usedTemplate, true);
    assert.equal(
      answer.text,
      "JB Hi-Fi 标价 A$285.00，用工行 环球旅行 Plus 金卡（Apple Pay），到手约 ¥1,279.20。网上查到的价格要以商家页面为准。",
    );
  });

  test("外部优惠原文里的数字可以出现在解释里", () => {
    const { answer } = build(
      {
        quotes: [priceQuote(airpods, ctx)],
        deals: [
          {
            merchant: "Apple",
            title: "Apple 教育优惠",
            detail: "学生购买 AirPods 可省 A$40",
          },
        ],
      },
      "JB Hi-Fi 到手约 ¥1,279.20；Apple 教育优惠说能省 A$40，要先核实学生身份。",
    );
    assert.equal(answer.usedTemplate, false);
    assert.equal(answer.deals.length, 1);
  });

  test("去 Markdown", () => {
    assert.equal(
      plainText("## 结论\n- **JB** 最省\n\n- 注意"),
      "结论\nJB 最省\n注意",
    );
  });
});

// 假模型的流式回复：先给搜索来源，再一段一段吐出列好的行
type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer P> ? P : never;
const searched = (
  lines: string[],
  sites = ["jbhifi.com.au"],
): StreamResult => ({
  stream: convertArrayToReadableStream<StreamPart>([
    { type: "stream-start", warnings: [] },
    ...sites.map((site, i): StreamPart => ({
      type: "source",
      sourceType: "url",
      id: `s${i}`,
      url: `https://vertexaisearch.cloud.google.com/grounding-api-redirect/${i}`,
      title: site,
    })),
    { type: "text-start", id: "t" },
    ...lines.map((line): StreamPart => ({
      type: "text-delta",
      id: "t",
      delta: `${line}\n`,
    })),
    { type: "text-end", id: "t" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage,
    },
  ]),
});

describe("解析 Gemini 列出来的行", () => {
  test("价格、优惠两种行；币种按写的，只写 $ 按澳元；同一家以第一次为准", () => {
    const parsed = parseSearchText(
      [
        "价格｜JB Hi-Fi｜AirPods Pro 3｜A$319",
        "- 价格 | Officeworks | Apple AirPods Pro 3 | 279.00 澳元",
        "价格｜JB Hi-Fi｜AirPods Pro 3｜A$429",
        "价格｜Amazon US｜AirPods Pro 3｜US$249",
        "优惠｜Apple｜Apple 教育优惠｜验证学生身份后约 9 折",
        "下面是我查到的结果：",
      ].join("\n"),
    );
    assert.deepEqual(
      parsed.quotes.map((q) => `${q.merchant} ${formatMoney(q.price)}`),
      ["JB Hi-Fi A$319.00", "Officeworks A$279.00", "Amazon US US$249.00"],
    );
    assert.equal(parsed.deals.length, 1);
    assert.deepEqual(parsed.skipped, ["下面是我查到的结果："]);
  });

  test("类别：在常见商户表里按表，不在就用主 Agent 传来的；付款按网上、网页填卡算", () => {
    const parsed = parseSearchText(
      "价格｜JB Hi-Fi｜AirPods Pro 3｜A$319\n价格｜Mwave｜AirPods Pro 3｜A$381.76",
      "购物",
    );
    assert.equal(parsed.quotes[0].category, "电子产品");
    assert.equal(parsed.quotes[1].category, "购物");
    assert.equal(parsed.quotes[1].price.amount, 38176);
    assert.ok(
      parsed.quotes.every((q) => q.channel === "线上" && !q.applePayAccepted),
    );
  });

  test("超过 3 家的丢掉并记下；价格写不出数字的整行丢掉", () => {
    const parsed = parseSearchText(
      [
        "价格｜A｜x｜A$1",
        "价格｜B｜x｜A$2",
        "价格｜C｜x｜A$3",
        "价格｜D｜x｜A$4",
        "价格｜E｜x｜价格见官网",
      ].join("\n"),
    );
    assert.equal(parsed.quotes.length, 3);
    assert.deepEqual(parsed.extraMerchants, ["D"]);
    assert.deepEqual(parsed.skipped, ["价格｜E｜x｜价格见官网"]);
  });

  test("币种识别", () => {
    assert.deepEqual(parsePrice("A$1,849"), {
      amount: 184900,
      currency: "AUD",
    });
    assert.deepEqual(parsePrice("850 AUD"), { amount: 85000, currency: "AUD" });
    assert.deepEqual(parsePrice("NZ$99.5"), { amount: 9950, currency: "NZD" });
    assert.equal(parsePrice("查不到"), null);
  });
});

describe("Agent 跑一轮（假模型）", () => {
  test("搜完按行解析、发进度提示、算卡、整理出比价卡", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        searched([
          "价格｜JB Hi-Fi｜AirPods Pro 3｜A$285",
          "优惠｜JB Hi-Fi｜JB Hi-Fi 以旧换新｜旧款 AirPods 可折抵换礼品卡",
        ]),
      ],
    });
    const progress: string[] = [];
    const run = await runAgent(
      "我想在 JB Hi-Fi 网上买 AirPods Pro 3，用哪张卡最省？",
      ctx,
      { onProgress: (t) => progress.push(t) },
      { model },
    );
    assert.ok(run.ok);
    assert.deepEqual(progress, [
      "网页搜完了，正在整理各家价格…",
      "查到 JB Hi-Fi A$285，正在算哪张卡最省…",
    ]);
    assert.equal(run.answer.rows.length, 1);
    assert.deepEqual(run.answer.rows[0].sources, ["jbhifi.com.au"]);
    // 按网上、网页填卡算（不假设能用 Apple Pay），数字全部来自代码
    assert.equal(run.answer.rows[0].quote.applePayAccepted, false);
    assert.equal(run.answer.usedTemplate, true);
    assert.deepEqual(run.merchantsTried, ["JB Hi-Fi"]);
    assert.equal(run.answer.deals.length, 1);
    // 用户的卡不发给 Google
    const sent = JSON.stringify(model.doStreamCalls[0].prompt);
    assert.ok(!sent.includes("畅享"));
  });

  test("列了 4 家：只算前 3 家，第 4 家记下来", async () => {
    const shops = ["JB Hi-Fi", "Officeworks", "The Good Guys", "Myer"];
    const model = new MockLanguageModelV4({
      doStream: [
        searched(
          shops.map((m) => `价格｜${m}｜AirPods Pro 3｜A$285`),
          ["jbhifi.com.au", "officeworks.com.au"],
        ),
      ],
    });
    const run = await runAgent("AirPods Pro 3 哪家便宜", ctx, {}, { model });
    assert.ok(run.ok);
    assert.equal(run.answer.rows.length, 2);
    assert.equal(run.answer.unsourced.length, 1);
    assert.deepEqual(run.merchantsTried, shops);
  });

  test("卡号在调用模型之前就拦下", async () => {
    const model = new MockLanguageModelV4({ doStream: [searched(["没查到"])] });
    const run = await runAgent(
      "我的卡号 6217 0000 1234 5678，帮我看看 MacBook 哪家便宜",
      ctx,
      {},
      { model },
    );
    assert.equal(run.ok, false);
    assert.equal(!run.ok && run.reason, "红线");
    assert.equal(model.doStreamCalls.length, 0);
  });

  test("模型出错：返回 ok: false", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error("服务暂时不可用");
      },
    });
    const run = await runAgent(
      "MacBook Air 哪家便宜",
      ctx,
      {},
      { model, timeoutMs: 5_000 },
    );
    assert.equal(run.ok, false);
    assert.equal(!run.ok && run.reason, "出错");
  });

  test("连续一段时间没动静就算卡住，不干等到总超时", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        // 开个头就再也不出字
        stream: new ReadableStream<StreamPart>({
          start(controller) {
            controller.enqueue({ type: "stream-start", warnings: [] });
          },
        }),
      }),
    });
    const started = Date.now();
    const run = await runAgent(
      "AirPods Pro 3 哪家便宜",
      ctx,
      {},
      { model, timeoutMs: 5_000, silenceMs: 100 },
    );
    assert.equal(run.ok, false);
    assert.equal(!run.ok && run.reason, "超时");
    assert.match(!run.ok ? (run.error ?? "") : "", /没有动静/);
    assert.ok(Date.now() - started < 2_000);
  });
});
