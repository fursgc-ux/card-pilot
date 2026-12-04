// Agent 用的模型和限额。日常问答、查进度、问规则仍用 DeepSeek（lib/llm.ts），只有 Agent 用 Gemini：
// 它自带 Google 搜索，而且能和我们自己的工具在同一次调用里一起用（第 6 步前的技术验证）。
// 密钥从环境变量 GOOGLE_GENERATIVE_AI_API_KEY 读，代码里不出现密钥。

import { google } from "@ai-sdk/google";

// 用到时再读环境变量：脚本里 .env.local 是在 import 之后才加载的
export function agentModelId(): string {
  return process.env.AGENT_MODEL || "gemini-3.8-flash";
}

export function agentModel() {
  return google(agentModelId());
}

// 思考档位用模型默认（选型 1A）：low 档快一倍，但技术验证时查错过一次价格。
// 比价不是结账前的快速询问，项目主人定了"让它查完再给结果"（B42）：总共最多等 150 秒；
// 另外连续 60 秒一个字都没有（思考、搜索、正文都没有）就算卡住，不干等。
// 只搜索、默认档位的对照：6 次 29 到 89 秒全部查完，中间最长停顿 26 秒
export const AGENT_TIMEOUT_MS = 150_000;
export const SILENCE_MS = 60_000;
export const MAX_MERCHANTS = 3; // 用户点名的商家一定查，另外最多再比 2 家

// 价格（每百万 token，美元），用来估算成本：按 Google 云公布的 Gemini 3.8 Flash 推广价
// （2026-12-31 前；2027 年起翻倍）粗算，AI Studio 的价格以账单为准。
// 搜索每月前 5,000 次免费，之后每 1,000 次 14 美元。
export const AGENT_PRICE_PER_MILLION = { input: 0.75, output: 3.75 };
export const SEARCH_PRICE_EACH_AFTER_FREE = 14 / 1000;

export function estimateAgentCostUsd(
  inputTokens: number,
  outputTokens: number,
): number {
  return (
    (inputTokens * AGENT_PRICE_PER_MILLION.input +
      outputTokens * AGENT_PRICE_PER_MILLION.output) /
    1_000_000
  );
}
