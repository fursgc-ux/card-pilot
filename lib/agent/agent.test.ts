// Agent 比价（第 6a 步）。运行：npm test
// 不调真模型：用 AI SDK 的假模型，按顺序吐出"调用工具""写结论"，检查我们这边的整理和把关。
// 真模型的效果用 npm run eval:agent 在本机跑。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { MockLanguageModelV4 } from "ai/test";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { formatMoney } from "../money";
import { merchantNotes } from "../merchants";
import { buildAgentAnswer, plainText, type AgentLog } from "./build";
import { priceQuote, quoteForModel } from "./quote";
import { runAgent } from "./run";
import { sitesFor, siteOf } from "./sources";
import type { PriceQuote } from "./types";

// 假模型一次回复的格式（从 AI SDK 的类型里取，不直接依赖 @ai-sdk/provider）
type LanguageModelV4GenerateResult = Awaited<
  ReturnType<MockLanguageModelV4["doGenerate"]>
>;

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
const callTool = (
  name: string,
  input: object,
  id = "c1",
): LanguageModelV4GenerateResult => ({
  content: [
    {
      type: "tool-call",
      toolCallId: id,
      toolName: name,
      input: JSON.stringify(input),
    },
  ],
  finishReason: { unified: "tool-calls", raw: undefined },
  usage,
  warnings: [],
});
const finalText = (
  text: string,
  site = "jbhifi.com.au",
): LanguageModelV4GenerateResult => ({
  content: [
    {
      type: "source",
      sourceType: "url",
      id: "s1",
      url: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc",
      title: site,
    },
    { type: "text", text },
  ],
  finishReason: { unified: "stop", raw: undefined },
  usage,
  warnings: [],
});
const airpodsCall = {
  merchant: "JB Hi-Fi",
  product: "AirPods Pro 3",
  amount: 285,
  currency: "AUD",
  category: "电子产品",
  channel: "线上",
  applePayAccepted: true,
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

describe("Agent 跑一轮（假模型）", () => {
  test("查到价格调工具、发进度提示、整理出比价卡", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        callTool("compute_saving", {
          quotes: [airpodsCall],
          deals: [
            {
              merchant: "JB Hi-Fi",
              title: "JB Hi-Fi 以旧换新",
              detail: "旧款 AirPods 可折抵换礼品卡",
            },
          ],
        }),
        finalText("JB Hi-Fi 用工行金卡 Apple Pay 最省，到手约 ¥1,279.20。"),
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
    assert.deepEqual(progress, ["查到 JB Hi-Fi A$285，正在算哪张卡最省…"]);
    assert.equal(run.answer.rows.length, 1);
    assert.deepEqual(run.answer.rows[0].sources, ["jbhifi.com.au"]);
    assert.equal(formatMoney(run.answer.rows[0].netCost), "¥1,279.20");
    assert.equal(run.answer.usedTemplate, false);
    assert.deepEqual(run.merchantsTried, ["JB Hi-Fi"]);
    assert.equal(run.answer.deals.length, 1);
  });

  test("几家报价一次交给工具；第 4 家不再算", async () => {
    const shops = ["JB Hi-Fi", "Officeworks", "The Good Guys", "Myer"];
    const model = new MockLanguageModelV4({
      doGenerate: [
        callTool(
          "compute_saving",
          {
            quotes: shops
              .slice(0, 3)
              .map((m) => ({ ...airpodsCall, merchant: m })),
          },
          "c1",
        ),
        callTool(
          "compute_saving",
          { quotes: [{ ...airpodsCall, merchant: "Myer" }] },
          "c2",
        ),
        finalText("比完了。"),
      ],
    });
    const run = await runAgent("AirPods Pro 3 哪家便宜", ctx, {}, { model });
    assert.ok(run.ok);
    assert.equal(run.answer.rows.length + run.answer.unsourced.length, 3);
    assert.deepEqual(run.merchantsTried, shops);
  });

  test("卡号在调用模型之前就拦下", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [finalText("不该调用")],
    });
    const run = await runAgent(
      "我的卡号 6217 0000 1234 5678，帮我看看 MacBook 哪家便宜",
      ctx,
      {},
      { model },
    );
    assert.equal(run.ok, false);
    assert.equal(!run.ok && run.reason, "红线");
    assert.equal(model.doGenerateCalls.length, 0);
  });

  test("模型出错：返回 ok: false，页面保留方案卡", async () => {
    const model = new MockLanguageModelV4({
      doGenerate: async () => {
        throw new Error("服务暂时不可用");
      },
    });
    const run = await runAgent("MacBook Air 哪家便宜", ctx, {}, { model });
    assert.equal(run.ok, false);
    assert.equal(!run.ok && run.reason, "出错");
  });
});
