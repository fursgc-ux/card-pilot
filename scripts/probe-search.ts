// 诊断 B42（联网比价查 AirPods 时快时慢、一半超时）：npm run probe:search
//   npm run probe:search -- --runs 3            每个商品跑 3 次（默认 2）
//   npm run probe:search -- --thinking low      思考档位（low、medium、high），不写用模型默认
//   npm run probe:search -- --only airpods      只查一个商品（airpods 或 coach）
// 需要 .env.local 里的 GOOGLE_GENERATIVE_AI_API_KEY。不接进产品，只用来做选择前的对照。
//
// 现在的比价是"一次调用里，Gemini 一边用 Google 搜索、一边调我们的算卡工具"（第 6 步技术验证时选的）。
// 这个脚本只让 Gemini 搜索、把价格列出来，不带我们的工具，看两件事：
//   1. 只搜索是不是明显更快、更稳：如果是，就有了"拆成两步"的依据（先搜价格，再由代码算卡）；
//   2. 慢的那几次是"一直在干活"（思考、搜索的字一直在出）还是"卡住没动静"（很久一个字都没有）。
//      所以用流式调用，记下第一个字多久出来、中间最长停了多久。
// 不涉及用户数据；终端打印搜到的价格和来源网站，不另存文件。

import { google } from "@ai-sdk/google";
import { streamText } from "ai";
import { agentModelId } from "../lib/agent/model";

try {
  process.loadEnvFile(".env.local");
} catch {}
if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
  console.error(".env.local 里还没有 GOOGLE_GENERATIVE_AI_API_KEY");
  process.exit(1);
}

const args = process.argv.slice(2);
const argOf = (name: string) =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const runs = Number(argOf("--runs") ?? 2);
const thinking = argOf("--thinking") as "low" | "medium" | "high" | undefined;
if (thinking && !["low", "medium", "high"].includes(thinking)) {
  console.error("--thinking 只能是 low、medium、high");
  process.exit(1);
}
const only = argOf("--only");
const TIMEOUT_MS = 90_000;

const PRODUCTS: Record<string, string> = {
  airpods: "AirPods Pro 3",
  coach: "Coach Tabby 26 单肩包",
};

const promptFor = (product: string) =>
  `在澳大利亚买 ${product}，用 Google 搜索查最多 3 家澳洲商家现在的售价。型号要和这里写的一致，搜到别的型号、别的代不算。
每家写一行：商家｜商品｜价格（澳元）｜网址。查不到就写"查不到"。只写这几行。`;

interface GoogleMeta {
  groundingMetadata?: { webSearchQueries?: string[] };
}

async function probeOnce(product: string) {
  const started = Date.now();
  let first: number | null = null;
  let last = started;
  let longestGap = 0;
  let thoughtChars = 0;
  let text = "";
  const counts: Record<string, number> = {};
  const result = streamText({
    model: google(agentModelId()),
    prompt: promptFor(product),
    tools: { google_search: google.tools.googleSearch({}) },
    providerOptions: {
      google: {
        thinkingConfig: {
          includeThoughts: true,
          ...(thinking && { thinkingLevel: thinking }),
        },
      },
    },
    abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    maxRetries: 0,
    onError: () => {}, // 错误在下面的循环里接住、只打一行；默认会把整个错误对象打出来
  });
  try {
    for await (const part of result.fullStream) {
      const now = Date.now();
      counts[part.type] = (counts[part.type] ?? 0) + 1;
      if (part.type === "error") throw part.error;
      if (part.type === "start" || part.type === "start-step") continue;
      first ??= now - started;
      longestGap = Math.max(longestGap, now - last);
      last = now;
      if (part.type === "reasoning-delta") thoughtChars += part.text.length;
      if (part.type === "text-delta") text += part.text;
    }
    const sources = await result.sources;
    const meta = ((await result.providerMetadata)?.google ?? {}) as GoogleMeta;
    return {
      ok: true as const,
      ms: Date.now() - started,
      first,
      longestGap,
      thoughtChars,
      text: text.trim(),
      queries: meta.groundingMetadata?.webSearchQueries ?? [],
      sites: [
        ...new Set(
          sources.flatMap((s) =>
            s.sourceType === "url" ? [s.title ?? s.url] : [],
          ),
        ),
      ],
    };
  } catch (e) {
    return {
      ok: false as const,
      ms: Date.now() - started,
      first,
      longestGap: Math.max(longestGap, Date.now() - last),
      thoughtChars,
      error:
        e instanceof Error
          ? `${e.name}: ${e.message}`.slice(0, 160)
          : "未知错误",
      counts,
    };
  }
}

async function main() {
  console.log(
    `模型 ${agentModelId()}，只搜索（不带算卡工具），思考档位 ${thinking ?? "默认"}，超时 ${TIMEOUT_MS / 1000} 秒，每个商品 ${runs} 次\n`,
  );
  const sec = (ms: number | null) =>
    ms === null ? "没有" : `${(ms / 1000).toFixed(1)} 秒`;
  const times: number[] = [];
  let failed = 0;
  for (const [key, product] of Object.entries(PRODUCTS)) {
    if (only && key !== only) continue;
    for (let i = 1; i <= runs; i++) {
      const r = await probeOnce(product);
      const timeline = `第一个字 ${sec(r.first)}，中间最长停顿 ${sec(r.longestGap)}，思考 ${r.thoughtChars} 字`;
      if (!r.ok) {
        failed++;
        console.log(
          `${key} 第 ${i} 次  ✗ ${sec(r.ms)}（${timeline}）：${r.error}`,
        );
        continue;
      }
      times.push(r.ms);
      console.log(
        `${key} 第 ${i} 次  ✓ ${sec(r.ms)}（${timeline}）；搜索词：${r.queries.join(" / ") || "无"}；来源网站：${r.sites.join("、") || "无"}`,
      );
      for (const line of r.text.split("\n").slice(0, 4))
        console.log(`      ${line}`);
    }
  }
  times.sort((a, b) => a - b);
  const pick = (q: number) =>
    times.length
      ? sec(times[Math.min(times.length - 1, Math.floor(q * times.length))])
      : "-";
  console.log(
    `\n汇总：成功 ${times.length} 次、失败 ${failed} 次；成功的用时 P50 ${pick(0.5)}、最慢 ${pick(1)}`,
  );
}

main();
