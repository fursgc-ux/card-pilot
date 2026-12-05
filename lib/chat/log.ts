// 事件日志（PRD 7.0"记忆"一节，参考 DeepSeek Harness 的"日志是唯一事实来源"）：
// 每一轮对话记一行：用户说了什么、调了哪些工具、工具交回什么、代码校验做了什么、最后怎么回答、花了多久。
// 用处：出问题能完整回放；是轨迹评测的原材料；以后挑候选 bad case 也从这里挑。
//
// 隐私（CLAUDE.md 第 5 节红线）：
// - 卡号、验证码在调模型之前就被拦下，那一轮只记"被拦下"，不记原话；
// - 只在本机开发时写，存进 data/private/chat-logs/（已被 .gitignore 忽略、不提交）；
// - 部署到线上（NODE_ENV=production）时不写，线上要不要记、存多久、要不要先征得同意，到 M6 再定。

import { appendFile, mkdir } from "node:fs/promises";
import type { ToolRecord } from "./assistant";

const DIR = "data/private/chat-logs";

export interface TurnLog {
  at: string; // ISO 时间
  conversationId: string;
  blocked?: string; // 被红线拦下的原因（不记原话）
  userText?: string;
  tools?: {
    name: string;
    input: unknown;
    checks: string[];
    facts: number; // 交回了几条事实（事实原文太长，不全记）
    card: string | null; // 画了什么卡片
  }[];
  rawText?: string; // 模型写的原话（核对没过时页面上看不到）
  finalText?: string;
  usedRewrite?: boolean; // 原话没过核对，让模型改写一次后过了
  rewrittenTo?: string; // 改写稿
  usedFallback?: boolean;
  unknownNumbers?: string[];
  judgments?: string[]; // 资料里没有依据的额度评价（B46）
  enrollment?: string[]; // 和报名提示矛盾的说法（B56）
  foreignWords?: string[];
  ms?: number;
  tokens?: { input: number; output: number };
  error?: string;
}

export function summarizeTools(records: ToolRecord[]): TurnLog["tools"] {
  return records.map((r) => ({
    name: r.name,
    input: r.input,
    checks: r.output.checks,
    facts: r.output.facts.length,
    card: r.output.card?.kind ?? null,
  }));
}

export async function logTurn(turn: TurnLog): Promise<void> {
  if (process.env.NODE_ENV === "production" || process.env.CHAT_LOG === "0")
    return;
  try {
    await mkdir(DIR, { recursive: true });
    await appendFile(
      `${DIR}/${turn.at.slice(0, 10)}.jsonl`,
      JSON.stringify(turn) + "\n",
    );
  } catch {
    // 日志写不进去不影响对话
  }
}
