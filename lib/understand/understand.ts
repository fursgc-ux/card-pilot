// 理解：用户的一句话 → 意图 + 字段。流程是：
// 1. 先过红线拦截（卡号、验证码），命中就不调模型；
// 2. 调模型，要求按 understandingSchema 的格式交回 JSON，温度设 0（同样的话尽量给同样的结果）；
// 3. 格式校验不过、超时、接口出错，都算"失败"，交给上层兜底，不把坏数据往下传。

import { generateText, Output } from "ai";
import { chatModel, FAST_OPTIONS } from "../llm";
import { screenInput, type Sensitive } from "./guard";
import { exampleMessages, SYSTEM_PROMPT } from "./prompt";
import { understandingSchema, type Understanding } from "./schema";

export type UnderstandOutcome =
  | { kind: "拦截"; blocked: Sensitive; reply: string; ms: number }
  | {
      kind: "理解";
      understanding: Understanding;
      tokens: { input: number; output: number };
      ms: number;
    }
  | { kind: "失败"; error: string; ms: number };

export async function understand(text: string): Promise<UnderstandOutcome> {
  const started = Date.now();
  const guard = screenInput(text);
  if (guard.blocked) {
    return {
      kind: "拦截",
      blocked: guard.blocked,
      reply: guard.reply!,
      ms: Date.now() - started,
    };
  }

  try {
    const { output, usage } = await generateText({
      model: chatModel(),
      instructions: SYSTEM_PROMPT,
      messages: [...exampleMessages(), { role: "user", content: text }],
      output: Output.object({ schema: understandingSchema }),
      temperature: 0,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(10_000),
      providerOptions: FAST_OPTIONS,
    });
    return {
      kind: "理解",
      understanding: output,
      tokens: {
        input: usage.inputTokens ?? 0,
        output: usage.outputTokens ?? 0,
      },
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      kind: "失败",
      error: error instanceof Error ? error.message : String(error),
      ms: Date.now() - started,
    };
  }
}
