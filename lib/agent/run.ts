// Agent 比价（M3 第 6a 步起；B42 后改成两步）：
//   第一步，Gemini 只用 Google 搜索，按固定格式把各家价格列出来（prompt.ts）；
//   第二步，代码逐行解析（parse.ts），每家报价交给规则引擎算刷哪张卡、省多少（quote.ts），整理成比价卡（build.ts）。
// 原来是"一次调用里，Gemini 一边搜索、一边调我们的算卡工具"。2026-12-03 起查 AirPods 约一半卡住，
// 放宽到 120 秒、调低思考档位都不行；只搜索时 12 次全部查完（B42 对照）。
// 比价不是结账前的快速询问，项目主人定了"让它查完再给结果"：思考档位用默认（质量优先），超时放宽到 150 秒，
// 另外看"多久没动静"：流式调用里思考和搜索的字一直在出，连续 60 秒一个字都没有才算卡住。
//
// 守的产品规则：
// - 红线先查：卡号、验证码在调用模型之前就拦下；用户的卡不发给 Google，算卡全在我们的代码里
// - 数字只来自代码：价格由代码从列出的行里解析，省多少由规则引擎算，比价卡上的话用代码模板
// - 网上的价格标出处、标"需核实"，用户可以改（第 6b 步）；对不上搜索来源的商家不参与比较
// - 超时或出错不硬撑：返回 ok: false
// 进度提示：搜索中每 20 秒报一次"还在搜"，搜完、每算完一家都报，让用户"等得明白"（选型 1A）

import { google } from "@ai-sdk/google";
import { streamText, type LanguageModel } from "ai";
import { formatMoneyShort } from "../money";
import type { MerchantCategory } from "../recommend/types";
import { screenInput } from "../understand/guard";
import { buildAgentAnswer, type AgentLog } from "./build";
import { agentModel, AGENT_TIMEOUT_MS, SILENCE_MS } from "./model";
import { parseSearchText } from "./parse";
import { searchInstructions } from "./prompt";
import { priceQuote, type QuoteContext } from "./quote";
import { siteOf } from "./sources";
import type { AgentAnswer, WebSource } from "./types";
import type { NumberCheck } from "../answer/check-numbers";

export type AgentContext = QuoteContext;

export interface AgentHooks {
  onProgress?: (text: string) => void;
}

export interface AgentDeps {
  model?: LanguageModel; // 测试时换成假模型
  timeoutMs?: number;
  silenceMs?: number; // 连续多久没动静算卡住
  // 思考档位，不填用模型默认（选型 1A，咨询类质量优先）。评测脚本用它做对照
  thinking?: "low" | "medium" | "high";
  // 商品类别（主 Agent 知道就传）：商家不在常见商户表里时用它
  category?: MerchantCategory;
}

export interface AgentTokens {
  input: number;
  output: number;
  reasoning: number;
}

export type AgentRun =
  | {
      ok: true;
      answer: AgentAnswer;
      numberCheck: NumberCheck;
      rawText: string; // Gemini 列出来的原文，评测时对照解析结果
      merchantsTried: string[]; // 列出来的所有商家（含超过家数被丢掉的），评测用来看有没有超过家数
      skippedLines: string[]; // 对不上格式、被丢掉的行
      searchQueries: string[];
      steps: number;
      tokens: AgentTokens;
      ms: number;
    }
  | {
      ok: false;
      reason: "红线" | "超时" | "出错";
      reply: string;
      error?: string;
      ms: number;
    };

export const AGENT_FAILED_REPLY =
  "联网比价这次没查到，先按上面的方案刷卡；也可以告诉我在哪家买、价格多少，我直接帮你算。";

interface GoogleMeta {
  groundingMetadata?: {
    webSearchQueries?: string[] | null;
    searchEntryPoint?: { renderedContent?: string | null } | null;
  } | null;
}

class Stalled extends Error {
  name = "TimeoutError";
}

export async function runAgent(
  question: string,
  ctx: AgentContext,
  hooks: AgentHooks = {},
  deps: AgentDeps = {},
): Promise<AgentRun> {
  const started = Date.now();
  const guard = screenInput(question);
  if (guard.blocked)
    return { ok: false, reason: "红线", reply: guard.reply!, ms: 0 };

  const timeoutMs = deps.timeoutMs ?? AGENT_TIMEOUT_MS;
  const silenceMs = deps.silenceMs ?? SILENCE_MS;
  const controller = new AbortController();
  const overall = setTimeout(
    () => controller.abort(new Stalled(`超过 ${timeoutMs / 1000} 秒`)),
    timeoutMs,
  );
  let silence: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(silence);
    silence = setTimeout(
      () =>
        controller.abort(new Stalled(`连续 ${silenceMs / 1000} 秒没有动静`)),
      silenceMs,
    );
  };
  // 搜索要几十秒，每 20 秒报一次还在搜，用户知道没卡住
  let searching = true;
  const ticker = setInterval(() => {
    if (searching)
      hooks.onProgress?.(
        `还在搜各家的价格（已经 ${Math.round((Date.now() - started) / 1000)} 秒）…`,
      );
  }, 20_000);

  try {
    heard();
    const result = streamText({
      model: deps.model ?? agentModel(),
      instructions: searchInstructions(),
      prompt: question,
      tools: { google_search: google.tools.googleSearch({}) },
      providerOptions: {
        google: {
          // 把思考的摘要也流回来：不显示给用户，只用来判断"还在干活"
          thinkingConfig: {
            includeThoughts: true,
            ...(deps.thinking && { thinkingLevel: deps.thinking }),
          },
        },
      },
      abortSignal: controller.signal,
      onError: () => {}, // 错误在下面接住；默认会把整个错误对象打到控制台
    });

    let text = "";
    for await (const part of result.fullStream) {
      heard();
      if (part.type === "error") throw part.error;
      if (part.type === "text-delta") {
        if (!text) {
          searching = false;
          hooks.onProgress?.("网页搜完了，正在整理各家价格…");
        }
        text += part.text;
      }
    }
    if (controller.signal.aborted) throw controller.signal.reason;
    searching = false;

    const parsed = parseSearchText(text, deps.category);
    const log: AgentLog = { quotes: [], deals: parsed.deals };
    for (const quote of parsed.quotes) {
      log.quotes.push(priceQuote(quote, ctx));
      hooks.onProgress?.(
        `查到 ${quote.merchant} ${formatMoneyShort(quote.price)}，正在算哪张卡最省…`,
      );
    }

    const sources: WebSource[] = (await result.sources).flatMap((src) =>
      src.sourceType === "url"
        ? [{ site: siteOf(src.url, src.title), url: src.url }]
        : [],
    );
    const meta = ((await result.providerMetadata)?.google ?? {}) as GoogleMeta;
    const usage = await result.totalUsage;

    // 比价卡上的话用代码模板（text 传空）：数字全部来自代码；解释由主对话的模型来写
    const { answer, numberCheck } = buildAgentAnswer(
      {
        question,
        log,
        sources,
        searchSuggestionHtml:
          meta.groundingMetadata?.searchEntryPoint?.renderedContent ?? null,
        text: "",
      },
      ctx.library,
      ctx.fx,
    );
    return {
      ok: true,
      answer,
      numberCheck,
      rawText: text,
      merchantsTried: [
        ...parsed.quotes.map((q) => q.merchant),
        ...parsed.extraMerchants,
      ],
      skippedLines: parsed.skipped,
      searchQueries: meta.groundingMetadata?.webSearchQueries ?? [],
      steps: (await result.steps).length,
      tokens: {
        input: usage.inputTokens ?? 0,
        output: usage.outputTokens ?? 0,
        reasoning: usage.outputTokenDetails?.reasoningTokens ?? 0,
      },
      ms: Date.now() - started,
    };
  } catch (error) {
    const e = error as { name?: string; message?: string; statusCode?: number };
    const timedOut =
      e.name === "TimeoutError" ||
      e.name === "AbortError" ||
      controller.signal.aborted;
    const reason = controller.signal.reason as { message?: string } | undefined;
    return {
      ok: false,
      reason: timedOut ? "超时" : "出错",
      reply: AGENT_FAILED_REPLY,
      // 只记错误信息和状态码，不记请求细节
      error: timedOut
        ? (reason?.message ?? e.message ?? "超时")
        : `${e.statusCode ?? ""} ${e.message ?? String(error)}`.trim(),
      ms: Date.now() - started,
    };
  } finally {
    clearTimeout(overall);
    clearTimeout(silence);
    clearInterval(ticker);
  }
}
