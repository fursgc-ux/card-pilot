// 主 Agent 和对话接口（第 6 步重构第 3 小步）。运行：npm test
// 用假模型（MockLanguageModelV4）按剧本回复，不联网、不花钱；验证的是代码这一侧：
// 红线、工具结果推给页面、模型的话压住再核对、比价的进度、事件日志不出错。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readUIMessageStream, type UIMessage } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { merchantNotes } from "../merchants";
import type { ToolRecord } from "./assistant";
import { checkReply, fallbackText, finalizeReply } from "./finalize";
import { EXAMPLE_QUESTIONS } from "./prompt";
import { chatStream, pickText, prepareMessages } from "./run";

process.env.CHAT_LOG = "0"; // 测试不写事件日志

type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer P> ? P : never;

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};
const streamOf = (parts: StreamPart[]): StreamResult => ({
  stream: convertArrayToReadableStream<StreamPart>([
    { type: "stream-start", warnings: [] },
    ...parts,
  ]),
});
const callTool = (name: string, input: object, id = "c1") =>
  streamOf([
    {
      type: "tool-call",
      toolCallId: id,
      toolName: name,
      input: JSON.stringify(input),
    },
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: undefined },
      usage,
    },
  ]);
const say = (text: string) =>
  streamOf([
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage,
    },
  ]);

const base = {
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: "2026-12-05",
};

const userMsg = (text: string, id = "u1"): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
});

// 跑一轮，返回页面最后拼出来的那条回答
async function runTurn(
  history: UIMessage[],
  model: MockLanguageModelV4,
  extra: Parameters<typeof chatStream>[0]["options"] = {},
  moreBase: Partial<Parameters<typeof chatStream>[0]["base"]> = {},
): Promise<{ message: UIMessage; snapshots: UIMessage[] }> {
  const prepared = prepareMessages(history);
  assert.ok(prepared.ok);
  const stream = chatStream({
    conversationId: "test",
    messages: prepared.messages,
    blocked: prepared.blocked,
    userText: prepared.userText,
    userMessages: prepared.userMessages,
    latest: prepared.latest,
    base: { ...base, ...moreBase },
    options: { model, ...extra },
  });
  const snapshots: UIMessage[] = [];
  for await (const message of readUIMessageStream({ stream }))
    snapshots.push(structuredClone(message));
  return { message: snapshots.at(-1)!, snapshots };
}

const textIn = (message: UIMessage) =>
  message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("");

describe("整理页面发来的对话", () => {
  test("历史里带卡号的那条换成占位说明，原话不发给模型", () => {
    const prepared = prepareMessages([
      userMsg("我的卡 6222 0212 3456 7890 123 能用吗", "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [{ type: "text", text: "不需要卡号" }],
      },
      userMsg("Coles 58 刀刷哪张", "u2"),
    ]);
    assert.ok(prepared.ok);
    assert.equal(prepared.blocked, null);
    const all = JSON.stringify(prepared.messages);
    assert.ok(!all.includes("6222"));
    assert.ok(all.includes("已被拦下"));
    assert.ok(!prepared.userText.includes("6222"));
    assert.ok(prepared.userText.includes("58"));
  });

  test("上一轮被打断留下的半截工具调用不带给模型", () => {
    const prepared = prepareMessages([
      userMsg("AirPods 在哪买便宜", "u1"),
      {
        id: "a1",
        role: "assistant",
        parts: [
          {
            type: "tool-compare_prices",
            toolCallId: "c1",
            state: "input-available",
            input: { request: "AirPods" },
          },
        ],
      },
      userMsg("算了，Coles 58 刀刷哪张", "u2"),
    ]);
    assert.ok(prepared.ok);
    assert.equal(prepared.messages[1].parts.length, 0);
  });

  test("带着被打断的历史，下一轮照样能跑", async () => {
    const model = new MockLanguageModelV4({ doStream: [say("好的。")] });
    const { message } = await runTurn(
      [
        userMsg("AirPods 在哪买便宜", "u1"),
        {
          id: "a1",
          role: "assistant",
          parts: [
            {
              type: "tool-compare_prices",
              toolCallId: "c1",
              state: "input-available",
              input: { request: "AirPods" },
            },
          ],
        },
        userMsg("算了不买了", "u2"),
      ],
      model,
    );
    assert.equal(textIn(message), "好的。");
  });

  test("最后一条不是用户的、太长的，直接拒绝", () => {
    assert.equal(prepareMessages([]).ok, false);
    assert.equal(prepareMessages([userMsg("a".repeat(301))]).ok, false);
  });
});

describe("核对模型的话", () => {
  const records: ToolRecord[] = [
    {
      name: "recommend_card",
      input: {},
      output: { facts: ["最省：建行，省 ¥17.04"], checks: [], card: null },
    },
  ];
  const sources = ["Coles 58 刀"];
  // 改写用的假模型：按顺序交回给定的话
  const rewriter = (...texts: string[]) =>
    new MockLanguageModelV4({
      doGenerate: texts.map((text) => ({
        content: [{ type: "text" as const, text }],
        finishReason: { unified: "stop" as const, raw: undefined },
        usage,
        warnings: [],
      })),
    });

  test("数字都对得上就照用，去掉 Markdown，不调改写", async () => {
    const model = rewriter();
    const out = await finalizeReply(
      "**建行**最省，省 ¥17.04",
      records,
      sources,
      model,
    );
    assert.equal(out.usedFallback, false);
    assert.equal(out.usedRewrite, false);
    assert.equal(out.text, "建行最省，省 ¥17.04");
    assert.equal(model.doGenerateCalls.length, 0);
  });

  test("数字对不上：带着问题让模型改一次，改对了就用改写稿", async () => {
    const model = rewriter("建行最省，省 ¥17.04。");
    const out = await finalizeReply(
      "建行最省，省 ¥20",
      records,
      sources,
      model,
    );
    assert.equal(out.usedRewrite, true);
    assert.equal(out.text, "建行最省，省 ¥17.04。");
    assert.deepEqual(out.problems.unknownNumbers, ["20"]);
    const asked = JSON.stringify(model.doGenerateCalls[0].prompt);
    assert.ok(asked.includes("这些数字在资料里找不到：20"));
  });

  test("改写还不对：用代码写的兜底，没卡片的结果直接列事实", async () => {
    const out = await finalizeReply(
      "建行最省，省 ¥20",
      records,
      sources,
      rewriter("建行最省，省 ¥21"),
    );
    assert.equal(out.usedFallback, true);
    assert.equal(out.text, "最省：建行，省 ¥17.04");
  });

  test("外文词核对：小写的外文词资料里没有就算对不上，商户名、常用词不算", () => {
    const facts = ["Woolworths 超市", "用 Apple Pay"];
    assert.deepEqual(checkReply("两个 beide 都算", facts).foreignWords, [
      "beide",
    ]);
    assert.deepEqual(
      checkReply("在 Woolworths 用 Apple Pay，打开 app 看看", facts)
        .foreignWords,
      [],
    );
  });

  test('B46 额度评价：资料里没有"快用完""只剩"就算对不上；资料里有就可以说', () => {
    assert.deepEqual(
      checkReply("餐饮 5% 快用完了，只剩 ¥92.68", [
        "这笔之后本期额度还剩 ¥92.68",
      ]).judgments,
      ["快用完", "只剩"],
    );
    assert.deepEqual(
      checkReply("中行 3% 额度快用完了", ['"中行 3%"额度快用完了']).judgments,
      [],
    );
  });

  test('B56 有报名提示却说"报不报名都不影响""不报名也不亏"：算对不上；没有报名提示时可以说', () => {
    const tip = [
      "报名提示：报名Apple Pay 首笔返 100%（最高 5 美元）后，用长城卓隽留学卡（澳元）能比现在的推荐多省 ¥19.97",
    ];
    assert.deepEqual(
      checkReply(
        "中行的 Apple Pay 两个活动还没报名，报不报都不影响这笔的最优选择。",
        tip,
      ).enrollment,
      ["报不报都不影响"],
    );
    assert.deepEqual(
      checkReply(
        "另外中行那两个活动你还没报名，报不报名都不影响这笔的选择。",
        tip,
      ).enrollment,
      ["报不报名都不影响"],
    );
    assert.deepEqual(checkReply("不报名也不亏。", tip).enrollment, [
      "不报名也不亏",
    ]);
    // 照报名提示说的：没问题
    assert.deepEqual(
      checkReply(
        "报名中行 Apple Pay 首笔返 100% 后，换长城卓隽卡能再多省一些。",
        tip,
      ).enrollment,
      [],
    );
    // 没有报名提示：报不报名确实不影响这笔，可以说
    assert.deepEqual(
      checkReply("报不报名都不影响这笔。", ["推荐：畅享留学白金卡"]).enrollment,
      [],
    );
  });

  test("没调工具、例句里的数字：算有出处（S8）", async () => {
    const out = await finalizeReply(
      `可以问"${EXAMPLE_QUESTIONS[0]}"`,
      [],
      [...sources, ...EXAMPLE_QUESTIONS],
      rewriter(),
    );
    assert.equal(out.usedFallback, false);
  });

  test('没调工具又没过：兜底是介绍能做什么，而不是"没把握"', () => {
    assert.match(fallbackText([]), /我能帮你算境外消费刷哪张卡/);
  });

  test("挑给用户看的话：拿到结果之前写的不要，之后各步连起来", () => {
    assert.equal(
      pickText([
        { text: "我先查一下。", calledData: true },
        { text: "比价没查到。", calledData: false },
        { text: "也可以先点上面选渠道。", calledData: false },
      ]),
      "比价没查到。\n也可以先点上面选渠道。",
    );
    assert.equal(
      pickText([
        { text: "你在门店还是网上付？", calledData: true },
        { text: "", calledData: false },
      ]),
      "你在门店还是网上付？",
    );
    // B45：写了话又给了按钮，回答就算完了；模型后面又把话重复一遍，不要
    assert.equal(
      pickText([
        { text: "", calledData: true },
        {
          text: "门店付用中行 Apple Pay；网上付用工行。你在哪买？",
          calledData: false,
          calledChips: true,
        },
        { text: "门店付就用中行，网上付就刷工行。", calledData: false },
      ]),
      "门店付用中行 Apple Pay；网上付用工行。你在哪买？",
    );
  });
});

describe("跑一轮对话（假模型）", () => {
  test("调工具算卡，卡片推给页面，模型的话核对后跟在后面", async () => {
    let factsSeen = "";
    const model = new MockLanguageModelV4({
      doStream: async (options) => {
        if (model.doStreamCalls.length === 1)
          return callTool("recommend_card", {
            merchant: "Coles",
            amount: 58,
            currency: "AUD",
            channel: "线下",
          });
        factsSeen = JSON.stringify(options.prompt);
        return say("我先查一下。建行这张在超市有 5% 返现，最划算。");
      },
    });
    const { message } = await runTurn([userMsg("Coles 58 刀刷哪张")], model);
    const tool = message.parts.find((p) => p.type === "tool-recommend_card");
    assert.ok(tool && "state" in tool && tool.state === "output-available");
    const output = (tool as { output: { card: { kind: string } | null } })
      .output;
    assert.ok(output.card, "页面要拿到卡片");
    // 模型看到的是事实清单，不是卡片 JSON
    assert.ok(factsSeen.includes("最省"));
    assert.ok(!factsSeen.includes('"kind"'));
    assert.equal(
      textIn(message),
      "我先查一下。建行这张在超市有 5% 返现，最划算。",
    );
  });

  test("M4 第 5 小步：说刚刚刷了、今天没找到这笔，代码替用户记下，模型照着说", async () => {
    const noted: unknown[] = [];
    let factsSeen = "";
    const model = new MockLanguageModelV4({
      doStream: async (options) => {
        if (model.doStreamCalls.length === 1)
          return callTool("recommend_card", {
            merchant: "Coles",
            amount: 60,
            currency: "AUD",
            channel: "线下",
            paid: true,
          });
        factsSeen = JSON.stringify(options.prompt);
        return say("好的，这笔记下了，48 小时内等银行短信对上。");
      },
    });
    const { message } = await runTurn(
      [userMsg("刚刚在 Coles 刷了 60")],
      model,
      {},
      {
        paidToday: [],
        notePaid: async (claim) => {
          noted.push(claim);
          return "noted";
        },
      },
    );
    assert.deepEqual(noted, [
      { amount: { amount: 6000, currency: "AUD" }, merchant: "Coles" },
    ]);
    assert.ok(factsSeen.includes("已经替用户记下了这笔"));
    assert.ok(factsSeen.includes("不要再推荐刷哪张卡"));
    assert.equal(
      textIn(message),
      "好的，这笔记下了，48 小时内等银行短信对上。",
    );
  });

  test("模型自己编数字：页面看不到原话，改成看卡片", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        callTool("recommend_card", {
          merchant: "Coles",
          amount: 58,
          currency: "AUD",
          channel: "线下",
        }),
        say("用建行，能省 ¥99.99。"),
      ],
    });
    const { message, snapshots } = await runTurn(
      [userMsg("Coles 58 刀刷哪张")],
      model,
    );
    assert.ok(!snapshots.some((m) => textIn(m).includes("99.99")));
    assert.match(textIn(message), /卡片/);
  });

  test("调工具前说的话不留，只留最后一步写的", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        streamOf([
          { type: "text-start", id: "t0" },
          { type: "text-delta", id: "t0", delta: "稍等，我算一下 58 这笔。" },
          { type: "text-end", id: "t0" },
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "recommend_card",
            input: JSON.stringify({ merchant: "Coles", channel: "线下" }),
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          },
        ]),
        say("建行最划算。"),
      ],
    });
    const { message } = await runTurn([userMsg("Coles 58 刀刷哪张")], model);
    assert.equal(textIn(message), "建行最划算。");
  });

  test("最新一条有卡号：不调模型，直接回固定的话", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error("不该调模型");
      },
    });
    const { message } = await runTurn(
      [userMsg("卡号 6222021234567890123 帮我查下")],
      model,
    );
    assert.equal(model.doStreamCalls.length, 0);
    assert.match(textIn(message), /不需要卡号/);
  });

  test("模型调用出错：直说没答上来，控制台不打印用户原话", async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw new Error("连不上");
      },
    });
    const printed: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) =>
      printed.push(args.map(String).join(" "));
    try {
      const { message } = await runTurn(
        [userMsg("Woolworths 30 刀刷哪张")],
        model,
        { timeoutMs: 5_000 },
      );
      assert.equal(textIn(message), "这次没答上来，请再问一次。");
    } finally {
      console.error = original;
    }
    assert.ok(!printed.join("\n").includes("Woolworths"));
  });

  test("快捷选项作为工具结果推给页面；问句和选项同一步写、下一步不写字也能留住问句", async () => {
    const model = new MockLanguageModelV4({
      doStream: [
        streamOf([
          { type: "text-start", id: "t0" },
          { type: "text-delta", id: "t0", delta: "你是在门店付还是网上付？" },
          { type: "text-end", id: "t0" },
          {
            type: "tool-call",
            toolCallId: "c1",
            toolName: "quick_replies",
            input: JSON.stringify({ options: ["门店付", "网上付"] }),
          },
          {
            type: "finish",
            finishReason: { unified: "tool-calls", raw: undefined },
            usage,
          },
        ]),
        say(""),
      ],
    });
    const { message } = await runTurn([userMsg("iPhone 刷哪张")], model);
    const chips = message.parts.find((p) => p.type === "tool-quick_replies");
    assert.deepEqual(
      (chips as { output: { options: string[] } }).output.options,
      ["门店付", "网上付"],
    );
    assert.equal(textIn(message), "你是在门店付还是网上付？");
  });

  test("B54 问怎么买、模型只算了卡没比价：代码要求下一步调比价，回答在比价之后写", async () => {
    const said = "给我妈想买个 coach 的包，怎么买比较合适";
    const model = new MockLanguageModelV4({
      doStream: [
        callTool("recommend_card", {
          merchant: "Coach",
          category: "购物",
          planned: true,
        }),
        callTool("compare_prices", { request: said }, "c2"),
        say("网上几家都查过了，结果在上面。"),
      ],
    });
    const { message } = await runTurn([userMsg(said)], model, {
      compareOverride: async () => ({
        facts: ["联网比价这次没查到价格（测试）"],
        checks: [],
        card: null,
      }),
    });
    const calls = model.doStreamCalls;
    // 第一步：必须调工具，只能调比价或算卡
    assert.equal(calls[0].toolChoice?.type, "required");
    assert.deepEqual(calls[0].tools?.map((t) => t.name).sort(), [
      "compare_prices",
      "recommend_card",
    ]);
    // 第一步只算了卡：第二步指定调比价
    assert.deepEqual(calls[1].toolChoice, {
      type: "tool",
      toolName: "compare_prices",
    });
    // 比完价就不再管，模型自己写回答
    assert.ok(!["required", "tool"].includes(calls[2].toolChoice?.type ?? ""));
    assert.ok(message.parts.some((p) => p.type === "tool-compare_prices"));
    assert.equal(textIn(message), "网上几家都查过了，结果在上面。");
  });

  test("B54 只问刷哪张卡：不强制调工具", async () => {
    const model = new MockLanguageModelV4({
      doStream: [say("你在门店付还是网上付？")],
    });
    await runTurn([userMsg("想买 iPhone 17 Pro，用哪张卡")], model);
    assert.ok(
      !["required", "tool"].includes(
        model.doStreamCalls[0].toolChoice?.type ?? "",
      ),
    );
  });

  test("联网比价先推进度（中间结果），再推最终结果", async () => {
    // 子 Agent 也用假模型：搜完只写"没查到" → 没有能比的价格，工具照样交回结果
    const sub = new MockLanguageModelV4({ doStream: [say("没查到")] });
    const model = new MockLanguageModelV4({
      doStream: [
        callTool("compare_prices", { request: "AirPods Pro 3 在哪买便宜" }),
        say("这次没查到价格，可以晚点再试。"),
      ],
    });
    const { message, snapshots } = await runTurn(
      [userMsg("AirPods Pro 3 在哪买便宜")],
      model,
      { compareDeps: { model: sub } },
    );
    const progress = snapshots
      .flatMap((m) => m.parts)
      .filter(
        (p) =>
          p.type === "tool-compare_prices" &&
          "preliminary" in p &&
          p.preliminary,
      );
    assert.ok(progress.length >= 1, "要先推进度");
    const done = message.parts.find(
      (p) => p.type === "tool-compare_prices",
    ) as {
      output: { facts: string[] };
      preliminary?: boolean;
    };
    assert.ok(!done.preliminary);
    assert.match(done.output.facts.join("\n"), /没查到/);
  });
});
