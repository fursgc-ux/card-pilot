// Agent 比价（M3 第 6a 步）：模型自己决定搜什么、比哪几家；每查到一家价格，就调用规则引擎算省多少。
// 和固定流程（lib/ask.ts）的分工：常见问题走固定流程，快、稳、便宜；大额比价和固定流程接不住的问题交给这里。
//
// 守的产品规则：
// - 红线先查：卡号、验证码在调用模型之前就拦下
// - 外部优惠跟着报价一起交给 compute_saving，不再单独调一次工具（少一轮）
// - 数字只来自工具：比价卡由代码整理（build.ts），模型写的解释要过数字核对
// - 网上的价格标出处、标"需核实"，用户可以改（第 6b 步）
// - 超时或出错不硬撑：返回 ok: false，页面保留方案卡
// 进度提示：每搜完一轮、每算完一家，就通过 onProgress 告诉页面，让用户"等得明白"（选型 1A）
//
// 第 6a 步评测后改过一次（P90 44.7 秒、2 / 8 超时）：原来每查到一家就单独调用一次工具，
// 一次比价要 5 到 6 轮，每轮都把前面的搜索结果再发一遍，输入涨到 1.8 万 token。
// 改成"先一次搜齐，再一次性把几家报价交给工具"，轮数和输入都少了。

import { google } from "@ai-sdk/google";
import { generateText, isStepCount, tool, type LanguageModel } from "ai";
import { z } from "zod";
import { CURRENCIES, formatMoneyShort, minorPerMajor } from "../money";
import { MERCHANT_CATEGORIES } from "../recommend/types";
import { screenInput } from "../understand/guard";
import { buildAgentAnswer, type AgentLog } from "./build";
import {
  agentModel,
  AGENT_TIMEOUT_MS,
  MAX_MERCHANTS,
  MAX_STEPS,
} from "./model";
import { agentInstructions } from "./prompt";
import {
  cardLabel,
  priceQuote,
  quoteForModel,
  type QuoteContext,
} from "./quote";
import { merchantKey, siteOf } from "./sources";
import type { AgentAnswer, WebSource } from "./types";
import type { NumberCheck } from "../answer/check-numbers";

export type AgentContext = QuoteContext;

export interface AgentHooks {
  onProgress?: (text: string) => void;
}

export interface AgentDeps {
  model?: LanguageModel; // 测试时换成假模型
  timeoutMs?: number;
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
      rawText: string; // 模型写的原话（没过核对时页面上看不到），评测时用来看为什么换了模板
      merchantsTried: string[]; // 交给过工具的商户（去重前），评测用来看有没有超过家数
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

const quoteInput = z.object({
  merchant: z.string().min(1).describe("商户英文官方名称，如 JB Hi-Fi、Apple"),
  product: z
    .string()
    .min(1)
    .describe("商品，写清型号和配置，如 MacBook Air 13 寸 M5 16GB/256GB"),
  amount: z.number().positive().describe("标价，按元写，如 399 表示 399 澳元"),
  currency: z.enum(CURRENCIES).describe("币种，澳洲商家一般是 AUD"),
  category: z.enum(MERCHANT_CATEGORIES).optional(),
  channel: z.enum(["线下", "线上"]).describe("网上下单写线上，去店里买写线下"),
  applePayAccepted: z
    .boolean()
    .describe(
      "付款时能不能用 Apple Pay；去店里一般能，网上看商家，不确定写 false",
    ),
});

const dealInput = z.object({
  merchant: z.string().min(1),
  title: z.string().min(1).max(40).describe("优惠名称，如 Apple 教育优惠"),
  detail: z
    .string()
    .min(1)
    .max(120)
    .describe("一句话说清条件和力度，照网页写，不要自己估算"),
});

interface GoogleMeta {
  groundingMetadata?: {
    webSearchQueries?: string[] | null;
    searchEntryPoint?: { renderedContent?: string | null } | null;
  } | null;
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

  const log: AgentLog = { quotes: [], deals: [] };
  const merchantsTried: string[] = [];

  const tools = {
    google_search: google.tools.googleSearch({}),
    compute_saving: tool({
      description: `用 Card Pilot 的规则引擎，算各家报价用用户的每张卡能省多少人民币（返现减手续费）、到手成本多少。几家报价一次传进来，最多 ${MAX_MERCHANTS} 家。省多少、到手成本只能以这个工具的结果为准。`,
      inputSchema: z.object({
        quotes: z.array(quoteInput).min(1).max(MAX_MERCHANTS),
        deals: z
          .array(dealInput)
          .max(3)
          .optional()
          .describe(
            "顺便记下查到的外部优惠（教育优惠、以旧换新、折扣码等），页面会标需核实；没有就不填",
          ),
      }),
      execute: async ({ quotes, deals }) => {
        log.deals.push(...(deals ?? []));
        return quotes.map((input) => {
          merchantsTried.push(input.merchant);
          const keys = new Set(
            log.quotes.map((q) => merchantKey(q.quote.merchant)),
          );
          if (
            !keys.has(merchantKey(input.merchant)) &&
            keys.size >= MAX_MERCHANTS
          )
            return {
              商户: input.merchant,
              结果: `已经比了 ${MAX_MERCHANTS} 家，这家不算，直接写结论`,
            };
          const result = priceQuote(
            {
              merchant: input.merchant,
              product: input.product,
              price: {
                amount: Math.round(
                  input.amount * minorPerMajor(input.currency),
                ),
                currency: input.currency,
              },
              category: input.category,
              channel: input.channel,
              applePayAccepted: input.applePayAccepted,
            },
            ctx,
          );
          log.quotes.push(result);
          hooks.onProgress?.(
            `查到 ${input.merchant} ${formatMoneyShort(result.quote.price)}，正在算哪张卡最省…`,
          );
          return quoteForModel(result, ctx.library);
        });
      },
    }),
  };

  try {
    const result = await generateText({
      model: deps.model ?? agentModel(),
      instructions: agentInstructions(
        ctx.user.cardIds.map((id) => cardLabel(id, ctx.library)),
      ),
      prompt: question,
      tools,
      stopWhen: isStepCount(MAX_STEPS),
      onStepEnd: (step) => {
        const meta = (step.providerMetadata?.google ?? {}) as GoogleMeta;
        const searched = meta.groundingMetadata?.webSearchQueries?.length ?? 0;
        if (
          searched > 0 &&
          step.toolCalls.every((c) => c.toolName !== "compute_saving")
        )
          hooks.onProgress?.("网页搜完了，正在核对各家价格…");
      },
      abortSignal: AbortSignal.timeout(deps.timeoutMs ?? AGENT_TIMEOUT_MS),
    });

    const sources: WebSource[] = result.steps.flatMap((s) =>
      s.sources.flatMap((src) =>
        src.sourceType === "url"
          ? [{ site: siteOf(src.url, src.title), url: src.url }]
          : [],
      ),
    );
    const metas = result.steps.map(
      (s) => (s.providerMetadata?.google ?? {}) as GoogleMeta,
    );
    const searchQueries = metas.flatMap(
      (m) => m.groundingMetadata?.webSearchQueries ?? [],
    );
    const searchSuggestionHtml =
      metas
        .map((m) => m.groundingMetadata?.searchEntryPoint?.renderedContent)
        .filter((html): html is string => !!html)
        .at(-1) ?? null;

    const { answer, numberCheck } = buildAgentAnswer(
      { question, log, sources, searchSuggestionHtml, text: result.text },
      ctx.library,
      ctx.fx,
    );
    return {
      ok: true,
      answer,
      numberCheck,
      rawText: result.text,
      merchantsTried,
      searchQueries,
      steps: result.steps.length,
      tokens: {
        input: result.totalUsage.inputTokens ?? 0,
        output: result.totalUsage.outputTokens ?? 0,
        reasoning: result.totalUsage.outputTokenDetails?.reasoningTokens ?? 0,
      },
      ms: Date.now() - started,
    };
  } catch (error) {
    const e = error as { name?: string; message?: string; statusCode?: number };
    const timedOut = e.name === "TimeoutError" || e.name === "AbortError";
    return {
      ok: false,
      reason: timedOut ? "超时" : "出错",
      reply: AGENT_FAILED_REPLY,
      // 只记错误信息和状态码，不记请求细节
      error: `${e.statusCode ?? ""} ${e.message ?? String(error)}`.trim(),
      ms: Date.now() - started,
    };
  }
}
