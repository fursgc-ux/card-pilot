// 技术验证（M3 第 6 步动手前）：Gemini 自带的 Google 搜索，和我们自己写的工具，
// 能不能在同一次调用里一起用。这一步只是试，不接进产品。
//
// 跑法：npm run try:agent              两道题各跑 2 次
//       npm run try:agent -- --runs 3   每道题跑 3 次
//       npm run try:agent -- --thinking low   调低模型的思考档位（minimal、low、medium、high），不写用模型默认
// 需要 .env.local 里的 GOOGLE_GENERATIVE_AI_API_KEY（要开通付费：Gemini 3 的联网搜索免费档不提供）。
// 可选：GEMINI_MODEL 换模型，不写就用 gemini-3.8-flash。
//
// 每次看四点：
//   1. 不报错
//   2. 真的搜了（有搜索词或来源）
//   3. 调了我们的 compute_saving
//   4. 回答里出现的人民币金额，都是 compute_saving 算出来的（模型没自己编）
// 完整记录存 data/private/eval-runs/agent-probe-时间.json（不提交）；终端只打汇总。

import { mkdirSync, writeFileSync } from "node:fs";
import { google } from "@ai-sdk/google";
import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import { campaigns, cards } from "../lib/cards";
import { appToday } from "../lib/dates";
import { fallbackFx } from "../lib/fx";
import { merchantNotes } from "../lib/merchants";
import { CURRENCIES, formatMoney, minorPerMajor } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import { MERCHANT_CATEGORIES } from "../lib/recommend/types";

try {
  process.loadEnvFile(".env.local");
} catch {}
if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
  console.error(".env.local 里还没有 GOOGLE_GENERATIVE_AI_API_KEY");
  process.exit(1);
}

const MODEL_ID = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const args = process.argv.slice(2);
const runs = args.includes("--runs")
  ? Number(args[args.indexOf("--runs") + 1])
  : 2;
const THINKING_LEVELS = ["minimal", "low", "medium", "high"] as const;
type ThinkingLevel = (typeof THINKING_LEVELS)[number];
const thinkingArg = args.includes("--thinking")
  ? args[args.indexOf("--thinking") + 1]
  : undefined;
if (
  thinkingArg !== undefined &&
  !THINKING_LEVELS.includes(thinkingArg as ThinkingLevel)
) {
  console.error(`--thinking 只能是 ${THINKING_LEVELS.join("、")}`);
  process.exit(1);
}
const thinking = thinkingArg as ThinkingLevel | undefined;

const QUESTIONS = [
  "我想在 JB Hi-Fi 网上买 AirPods Pro 3，现在多少钱？用哪张卡最省？",
  "在 Apple 澳洲官网买一台最低配的 13 寸 MacBook Air 要多少钱？刷哪张卡划算？",
];

const INSTRUCTIONS = `你是 Card Pilot 的购物助手，用户是在澳洲用中国信用卡消费的留学生。
做法：
1. 先用 Google 搜索查这件商品在用户说的商家现在的标价（澳元）。
2. 再调用 compute_saving，把查到的标价传进去，算用户哪张卡最省。
3. 用简体中文回答，3 到 5 句：标价多少、价格从哪查到的、建议用哪张卡、能省多少。
规则：能省多少、手续费这些数字只能照抄 compute_saving 返回的结果，不能自己算，也不能编；网上查到的价格要提醒"以商家页面为准"。`;

const date = appToday();
const library = { cards, campaigns, merchantNotes };
const user = {
  cardIds: initialSelectedCardIds,
  enrolledCampaignIds: initialEnrolledCampaignIds,
  usage: {},
};
const cardName = (id: string) => {
  const card = cards.find((c) => c.id === id)!;
  return `${card.short} ${card.name}`;
};

interface ComputeCall {
  input: unknown;
  output: unknown;
  savings: string[]; // 工具结果里出现的人民币金额，用来核对回答
}

function makeComputeTool(calls: ComputeCall[]) {
  return tool({
    description:
      "用 Card Pilot 的规则引擎，算一笔消费用用户的每张卡能省多少人民币（返现减去手续费）。省多少、手续费只能以这个工具的结果为准。",
    inputSchema: z.object({
      amount: z
        .number()
        .positive()
        .describe("商品价格，按元写，如 399 表示 399 澳元"),
      currency: z.enum(CURRENCIES).describe("币种，澳洲商家一般是 AUD"),
      merchant: z.string().describe("商户名，如 JB Hi-Fi"),
      category: z.enum(MERCHANT_CATEGORIES).optional(),
      channel: z.enum(["线下", "线上"]),
      applePayAccepted: z
        .boolean()
        .describe("付款时能不能用 Apple Pay；线下一般能，网上看商家"),
    }),
    execute: async (input) => {
      const rec = recommend(
        {
          amount: {
            amount: Math.round(input.amount * minorPerMajor(input.currency)),
            currency: input.currency,
          },
          merchant: input.merchant,
          category: input.category,
          region: "澳大利亚",
          channel: input.channel,
          applePayAccepted: input.applePayAccepted,
          date,
        },
        user,
        library,
        fallbackFx,
      );
      const options = rec.options.slice(0, 3).map((o) => ({
        卡: cardName(o.cardId),
        支付方式: o.method,
        实际省: formatMoney(o.saving),
        计入的活动: o.rewards.map((r) => r.title),
        提醒: o.warnings,
      }));
      const output = {
        说明: "汇率为估算；按省下的钱从多到少排",
        选项: options,
        报名提示: rec.enrollTip
          ? `${cardName(rec.enrollTip.cardId)} 再报名 ${rec.enrollTip.campaigns.map((c) => `「${c.title}」`).join("")}，这笔能再多省 ${formatMoney(rec.enrollTip.extra)}`
          : null,
      };
      calls.push({
        input,
        output,
        savings: [...JSON.stringify(output).matchAll(/¥[\d,]+\.\d{2}/g)].map(
          (m) => m[0],
        ),
      });
      return output;
    },
  });
}

interface RunRecord {
  question: string;
  run: number;
  ok: boolean;
  error?: string;
  ms: number;
  steps?: number;
  searchQueries?: string[];
  sources?: { url?: string; title?: string }[];
  computeCalls?: ComputeCall[];
  text?: string;
  moneyInText?: string[];
  unmatchedMoney?: string[];
  tokens?: { input?: number; output?: number; reasoning?: number };
}

async function once(question: string, run: number): Promise<RunRecord> {
  const calls: ComputeCall[] = [];
  const started = Date.now();
  try {
    const result = await generateText({
      model: google(MODEL_ID),
      instructions: INSTRUCTIONS,
      prompt: question,
      tools: {
        google_search: google.tools.googleSearch({}),
        compute_saving: makeComputeTool(calls),
      },
      stopWhen: isStepCount(6),
      ...(thinking && {
        providerOptions: {
          google: { thinkingConfig: { thinkingLevel: thinking } },
        },
      }),
    });
    const ms = Date.now() - started;
    const searchQueries = result.steps.flatMap((s) => {
      const meta = s.providerMetadata?.google as
        | { groundingMetadata?: { webSearchQueries?: string[] | null } | null }
        | undefined;
      return meta?.groundingMetadata?.webSearchQueries ?? [];
    });
    const sources = result.steps.flatMap((s) =>
      s.sources.map((src) =>
        src.sourceType === "url"
          ? { url: src.url, title: src.title }
          : { title: src.title },
      ),
    );
    const moneyInText = [...result.text.matchAll(/¥\s?[\d,]+(?:\.\d+)?/g)].map(
      (m) => m[0].replace(/\s/g, ""),
    );
    const known = new Set(calls.flatMap((c) => c.savings));
    return {
      question,
      run,
      ok: true,
      ms,
      steps: result.steps.length,
      searchQueries,
      sources,
      computeCalls: calls,
      text: result.text,
      moneyInText,
      unmatchedMoney: moneyInText.filter((m) => !known.has(m)),
      tokens: {
        input: result.totalUsage.inputTokens,
        output: result.totalUsage.outputTokens,
        reasoning: result.totalUsage.outputTokenDetails?.reasoningTokens,
      },
    };
  } catch (error) {
    // 只记错误信息和状态码，不记请求细节
    const e = error as { message?: string; statusCode?: number };
    return {
      question,
      run,
      ok: false,
      error: `${e.statusCode ?? ""} ${e.message ?? String(error)}`.trim(),
      ms: Date.now() - started,
    };
  }
}

async function main() {
  console.log(
    `模型 ${MODEL_ID}，思考档位 ${thinking ?? "默认"}，日期 ${date}，每道题跑 ${runs} 次\n`,
  );
  const records: RunRecord[] = [];
  for (const [qi, question] of QUESTIONS.entries()) {
    for (let run = 1; run <= runs; run++) {
      const r = await once(question, run);
      records.push(r);
      const mark = (b: boolean) => (b ? "✓" : "✗");
      if (!r.ok) {
        console.log(
          `题 ${qi + 1} 第 ${run} 次  ✗ 报错（${r.ms} ms）：${r.error}`,
        );
        continue;
      }
      const searched =
        (r.searchQueries?.length ?? 0) > 0 || (r.sources?.length ?? 0) > 0;
      const used = (r.computeCalls?.length ?? 0) > 0;
      const clean = used && (r.unmatchedMoney?.length ?? 0) === 0;
      const prices = (r.computeCalls ?? [])
        .map((c) => {
          const i = c.input as { amount: number; currency: string };
          return `${i.amount} ${i.currency}`;
        })
        .join("、");
      console.log(
        `题 ${qi + 1} 第 ${run} 次  不报错 ✓  搜了 ${mark(searched)}（${r.searchQueries?.length ?? 0} 个搜索词，${r.sources?.length ?? 0} 个来源）  调了工具 ${mark(used)}${prices ? `（传入 ${prices}）` : ""}  金额都来自工具 ${mark(clean)}  ${r.ms} ms，${r.steps} 步，输入 ${r.tokens?.input ?? "?"} / 输出 ${r.tokens?.output ?? "?"}（其中思考 ${r.tokens?.reasoning ?? "?"}）tokens`,
      );
    }
  }

  const passed = records.filter(
    (r) =>
      r.ok &&
      ((r.searchQueries?.length ?? 0) > 0 || (r.sources?.length ?? 0) > 0) &&
      (r.computeCalls?.length ?? 0) > 0 &&
      (r.unmatchedMoney?.length ?? 0) === 0,
  ).length;
  const times = records
    .filter((r) => r.ok)
    .map((r) => r.ms)
    .sort((a, b) => a - b);
  console.log(
    `\n四点全过：${passed} / ${records.length}；耗时中位数 ${times.length ? times[Math.floor((times.length - 1) / 2)] : "-"} ms，最慢 ${times.at(-1) ?? "-"} ms`,
  );

  mkdirSync("data/private/eval-runs", { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const file = `data/private/eval-runs/agent-probe-${stamp}.json`;
  writeFileSync(
    file,
    JSON.stringify({ model: MODEL_ID, thinking, date, records }, null, 2),
  );
  console.log(`完整记录：${file}`);
}

main();
