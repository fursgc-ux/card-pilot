// 主 Agent（M3 第 6 步重构第 3 小步，PRD 7.0）：读完整段对话，自己决定直接回答、追问，还是调用工具。
// 用 AI SDK 的 ToolLoopAgent：模型调工具 → 看结果 → 再决定，最多 6 轮。
//
// 工具结果有两份：
// - 给页面的：完整输出（含卡片），页面一收到就画卡片（生成式界面）；
// - 给模型的：只有事实清单和代码校验（toModelOutput），不把卡片 JSON 塞进上下文。
// 每次工具调用都记进 collector：本轮的事实清单是核对模型回答的标准，也写进事件日志。

import { isStepCount, tool, ToolLoopAgent, type LanguageModel } from "ai";
import { z } from "zod";
import type { AgentDeps } from "../agent/run";
import { chatModel, FAST_OPTIONS } from "../llm";
import {
  CAMPAIGN_RULES_DESCRIPTION,
  CARD_PROGRESS_DESCRIPTION,
  COMPARE_PRICES_DESCRIPTION,
  RECOMMEND_CARD_DESCRIPTION,
  campaignQueryInput,
  campaignRules,
  cardProgress,
  claimFacts,
  comparePrices,
  comparePricesInput,
  recommendCard,
  recommendCardInput,
  shoppingAsked,
  SKIPPED_COMPARE,
  whereToBuyAsked,
  type ToolContext,
  type ToolOutput,
} from "../tools";
import { assistantInstructions, groundTexts } from "./prompt";

export const MAX_STEPS = 6;

export interface ToolRecord {
  name: string;
  input: unknown;
  output: ToolOutput;
}

// 联网比价运行中的"中间结果"：页面拿来显示进度，模型看不到
export interface ToolProgress {
  status: "running";
  progress: string;
}

export interface AssistantOptions {
  model?: LanguageModel; // 测试时换成假模型
  compareDeps?: AgentDeps; // 比价子 Agent 的模型（测试时换成假的）
  // 脚本里不想真的联网时，用它替换比价工具的执行（返回固定结果）
  compareOverride?: (request: string) => Promise<ToolOutput>;
}

// 给模型看的：事实清单 + 代码校验，一行一条，末尾注明用户看没看到卡片（S3、S9：没卡片时模型不说数，用户什么都看不到）。
// 历史里的工具结果是页面传回来的，格式不对就当没有
function forModel(output: ToolOutput) {
  const facts = Array.isArray(output?.facts) ? output.facts : [];
  const checks = Array.isArray(output?.checks) ? output.checks : [];
  const lines = [
    ...facts,
    ...checks.map((c) => `代码校验：${c}`),
    ...(Array.isArray(output?.sources) && output.sources.length
      ? [
          `出处：${output.sources.map((s) => `${s.title}（${s.where}）`).join("；")}`,
        ]
      : []),
    output?.card
      ? "（页面已把这个结果画成卡片给用户看了）"
      : "（这个结果没有卡片，用户只看得到你写的话）",
    ...(Array.isArray(output?.quickReplies) && output.quickReplies.length
      ? [
          `（页面已经给了按钮：${output.quickReplies.join(" / ")}，不用再调 quick_replies 给同样的选项）`,
        ]
      : []),
  ];
  return { type: "text" as const, value: lines.join("\n") };
}

export function createAssistant(
  ctx: ToolContext,
  options: AssistantOptions = {},
) {
  const records: ToolRecord[] = [];
  const record = (name: string, input: unknown, output: ToolOutput) => {
    records.push({ name, input, output });
    return output;
  };

  const tools = {
    recommend_card: tool({
      description: RECOMMEND_CARD_DESCRIPTION,
      inputSchema: recommendCardInput,
      execute: async (input) => {
        let output = recommendCard(input, ctx);
        // 用户说已经付了、今天又没找到这笔（M4 第 5 小步）：工具只说"要记"，真的写进去在这里做，
        // 按写没写成补上事实；模型只能照这几句说，不会出现"说记下了其实没记"
        if (output.paidClaim && ctx.notePaid) {
          const claim = output.paidClaim;
          const result = await ctx
            .notePaid(claim)
            .catch(() => "failed" as const);
          output = { ...output, facts: claimFacts(result, claim) };
        }
        return record("recommend_card", input, output);
      },
      toModelOutput: ({ output }) => forModel(output),
    }),
    card_progress: tool({
      description: CARD_PROGRESS_DESCRIPTION,
      inputSchema: campaignQueryInput,
      execute: async (input) =>
        record("card_progress", input, cardProgress(input, ctx)),
      toModelOutput: ({ output }) => forModel(output),
    }),
    campaign_rules: tool({
      description: CAMPAIGN_RULES_DESCRIPTION,
      inputSchema: campaignQueryInput,
      execute: async (input) =>
        record("campaign_rules", input, campaignRules(input, ctx)),
      toModelOutput: ({ output }) => forModel(output),
    }),
    compare_prices: tool({
      description: COMPARE_PRICES_DESCRIPTION,
      inputSchema: comparePricesInput,
      // 一边跑一边交"中间结果"（进度），最后交真正的结果；页面拿中间结果显示进度
      execute: async function* (
        input,
      ): AsyncGenerator<ToolOutput | ToolProgress, void> {
        // 用户没问在哪买：不联网，也不先推"正在查"的进度（B47）
        if (!shoppingAsked(ctx)) {
          yield record("compare_prices", input, SKIPPED_COMPARE);
          return;
        }
        if (options.compareOverride) {
          const output = await options.compareOverride(input.request);
          yield record("compare_prices", input, output);
          return;
        }
        const updates: string[] = [];
        let wake: (() => void) | null = null;
        let result: ToolOutput | null = null;
        const running = comparePrices(
          input,
          ctx,
          (text) => {
            updates.push(text);
            wake?.();
          },
          options.compareDeps,
        ).then((output) => {
          result = output;
          wake?.();
        });
        yield { status: "running", progress: "正在联网查各家的价格…" };
        while (result === null) {
          if (updates.length === 0)
            await new Promise<void>((resolve) => (wake = resolve));
          wake = null;
          while (updates.length)
            yield { status: "running", progress: updates.shift()! };
        }
        await running;
        // AI SDK 把最后一次交出的值当作最终结果（前面的都算中间结果）
        yield record("compare_prices", input, result);
      },
      toModelOutput: ({ output }) =>
        output && "facts" in output
          ? forModel(output)
          : { type: "text", value: "比价没有跑完" },
    }),
    // 追问的快捷按钮（选型 2B）：页面把选项画成按钮，点一下就当用户发了这句话
    quick_replies: tool({
      description:
        '给用户 2 到 4 个可以点的短选项（如"门店付""网上付"），用于需要用户补充、答案就那么几种的时候。先给方案，再给选项。',
      inputSchema: z.object({
        options: z.array(z.string().min(1).max(16)).min(2).max(4),
      }),
      execute: async ({ options: choices }) => ({ options: choices }),
      toModelOutput: () => ({
        type: "text" as const,
        value:
          "快捷选项已经显示给用户。前面已经回答过的话，就直接结束，不要再重复一遍。",
      }),
    }),
  };

  const model = options.model ?? chatModel();
  const mustCompare = whereToBuyAsked(ctx);
  const agent = new ToolLoopAgent({
    model,
    instructions: assistantInstructions(ctx),
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    providerOptions: FAST_OPTIONS,
    // B54：用户明确问去哪买、怎么买，模型有时不比价，反过来问"要不要帮你比价"。
    // 每一步开始前由代码检查：还没比价，就要求这一步必须调工具——
    // 第一步只能调比价或算卡（两个可以一起调，方案卡照样马上出来）；第一步只算了卡，第二步指定调比价。
    // 回答是看完比价结果才写的，不会出现"嘴上问要不要比、页面却在比"
    prepareStep: ({ stepNumber, steps }) => {
      if (!mustCompare) return undefined;
      const compared = steps.some((step) =>
        step.toolCalls.some((call) => call.toolName === "compare_prices"),
      );
      if (compared) return undefined;
      return stepNumber === 0
        ? {
            toolChoice: "required",
            activeTools: ["compare_prices", "recommend_card"],
          }
        : { toolChoice: { type: "tool", toolName: "compare_prices" } };
    },
    // 默认会把整个错误对象打到控制台，里面带着发给模型的完整对话（用户原话）。
    // 换成只记错误类型和一句说明，线上日志里不出现用户说的话
    onError: ({ error }) => {
      const brief =
        error instanceof Error
          ? `${error.name}: ${error.message}`.slice(0, 200)
          : "未知错误";
      console.error(`[chat] 模型调用出错 ${brief}`);
    },
  });

  // grounds：核对模型的话时，除了工具事实，数字还可以出自哪里（卡和活动清单、例句）
  return { agent, records, model, grounds: groundTexts(ctx) };
}
