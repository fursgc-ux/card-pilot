// 大模型的统一入口。业务代码只从这里拿模型，换模型只改这一个文件或环境变量。
// 密钥从环境变量 DEEPSEEK_API_KEY 读（放在 .env.local 或部署平台），代码里不出现密钥。

import { deepseek } from "@ai-sdk/deepseek";

// deepseek-flash 跟着 DeepSeek 最新的 Flash 版本走；要固定版本可以在 .env.local 里写 DEEPSEEK_MODEL
export const MODEL_ID = process.env.DEEPSEEK_MODEL || "deepseek-flash";

export function chatModel() {
  return deepseek(MODEL_ID);
}

// 理解、解释这类任务不需要模型"先想一会儿"，关掉思考模式更快更便宜
export const FAST_OPTIONS = {
  deepseek: { thinking: { type: "disabled" as const } },
};

// 价格（每百万 token，美元），用来估算成本。截至 2026 年 10 月的闲时价，高峰时段翻倍；
// 价格经常调，正式算成本前要去 DeepSeek 官网核对。
export const PRICE_PER_MILLION = { input: 0.15, output: 0.6 };

export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
): number {
  return (
    (inputTokens * PRICE_PER_MILLION.input +
      outputTokens * PRICE_PER_MILLION.output) /
    1_000_000
  );
}
