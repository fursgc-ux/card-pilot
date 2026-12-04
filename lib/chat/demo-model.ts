// 演示模式（只在本机开发时用）：CHAT_MOCK=1 npm run dev。
// 不调真模型、不花钱、不用密钥：用两个假模型按关键词"演"主 Agent 和比价搜索，
// 但工具都是真的——卡片上的数字是规则引擎真算的，红线、数字核对、事件日志也都照常跑。
// 用途：改页面时不用每次都等真模型；云端没有密钥时也能看页面效果（CLAUDE.md 第 4 条"先 Mock 再接真数据"）。
// 线上（NODE_ENV=production）不会用到，见 app/api/chat/route.ts。

import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import type { AssistantOptions } from "./assistant";

type StreamResult = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>;
type StreamPart =
  StreamResult["stream"] extends ReadableStream<infer P> ? P : never;
type CallOptions = Parameters<MockLanguageModelV4["doStream"]>[0];

const usage = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

function stream(parts: StreamPart[], delayMs = 300): StreamResult {
  return {
    stream: simulateReadableStream<StreamPart>({
      chunks: [{ type: "stream-start", warnings: [] }, ...parts],
      initialDelayInMs: delayMs,
      chunkDelayInMs: 30,
    }),
  };
}

const say = (text: string) =>
  stream([
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
    {
      type: "finish",
      finishReason: { unified: "stop", raw: undefined },
      usage,
    },
  ]);

const call = (...calls: [string, object][]) =>
  stream([
    ...calls.map(([toolName, input], i): StreamPart => ({
      type: "tool-call",
      toolCallId: `demo-${Date.now()}-${i}`,
      toolName,
      input: JSON.stringify(input),
    })),
    {
      type: "finish",
      finishReason: { unified: "tool-calls", raw: undefined },
      usage,
    },
  ]);

function lastUserText(options: CallOptions): string {
  const user = options.prompt.findLast((m) => m.role === "user");
  if (!user || typeof user.content === "string") return "";
  return user.content
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join("");
}

// 主 Agent 的替身：工具结果回来了就说一句；否则按关键词决定调哪个工具
function demoChatModel() {
  return new MockLanguageModelV4({
    doStream: async (options) => {
      if (options.prompt.at(-1)?.role === "tool")
        return say(
          "（演示模式：这句话是假模型写的，卡片上的数字是代码真算的。）",
        );
      const text = lastUserText(options);
      // 金额：后面跟着"刀、澳元"之类，或者在句尾（"Coles 58"）；"iPhone 17 Pro"里的 17 不算
      const amount = text
        .match(/(\d+(?:\.\d+)?)\s*(?:刀|澳元|澳币|AUD)|(\d+(?:\.\d+)?)\s*$/)
        ?.slice(1)
        .find(Boolean);
      if (/在哪买|哪家|便宜|划算/.test(text))
        return call(
          ["compare_prices", { request: text, category: "电子产品" }],
          [
            "recommend_card",
            {
              merchant: text.slice(0, 20),
              category: "电子产品",
              planned: true,
            },
          ],
        );
      if (/还剩|进度|还能拿/.test(text))
        return call([
          "card_progress",
          { campaignIds: ["boc-visa-offline-3pct"] },
        ]);
      if (/一起拿|叠加|报名/.test(text))
        return call([
          "campaign_rules",
          { campaignIds: ["ccb-changxiang-1pct", "ccb-study-dining-5pct"] },
        ]);
      if (amount)
        return call([
          "recommend_card",
          {
            merchant: text.split(/[\s\d]/)[0] || text,
            amount: Number(amount),
            currency: "AUD",
            channel: /网上|线上/.test(text) ? "线上" : "线下",
          },
        ]);
      if (/刷哪张|怎么付/.test(text))
        return call(
          [
            "recommend_card",
            { merchant: text.replace(/刷哪张卡?|怎么付/g, "").trim() || text },
          ],
          ["quick_replies", { options: ["门店付", "网上付"] }],
        );
      return say(
        '（演示模式）我能算境外消费刷哪张卡、怎么付最省，比如可以问"Woolworths 45 刀刷哪张"。',
      );
    },
  });
}

// 比价搜索的替身：慢慢吐出三行价格，页面能看到进度一条条变
function demoSearchModel() {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream<StreamPart>({
        chunks: [
          { type: "stream-start", warnings: [] },
          ...["jbhifi.com.au", "officeworks.com.au", "apple.com"].map(
            (site, i): StreamPart => ({
              type: "source",
              sourceType: "url",
              id: `s${i}`,
              url: `https://example.com/demo/${i}`,
              title: site,
            }),
          ),
          { type: "text-start", id: "t" },
          ...[
            "价格｜JB Hi-Fi｜（演示）AirPods Pro 3｜A$319",
            "价格｜Officeworks｜（演示）AirPods Pro 3｜A$279",
            "价格｜Apple｜（演示）AirPods Pro 3｜A$429",
            "优惠｜Apple｜（演示）教育优惠｜验证学生身份后有折扣，需核实",
          ].map((line): StreamPart => ({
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
        ],
        initialDelayInMs: 3_000,
        chunkDelayInMs: 600,
      }),
    }),
  });
}

export function demoOptions(): AssistantOptions {
  return {
    model: demoChatModel(),
    compareDeps: { model: demoSearchModel() },
  };
}
