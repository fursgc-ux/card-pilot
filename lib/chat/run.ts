// 跑一轮对话（M3 第 6 步重构第 3 小步）：页面把整段对话发来，这里交回一条"界面消息流"。
// 流里按顺序是：工具调用和结果（页面画成卡片、比价进度）→ 核对过的一两句解释。
//
// 三道关，都在代码里，不靠模型自觉：
// 1. 红线：每条用户消息调模型之前都查卡号、验证码；查到的那条换成占位说明，原话不发给模型；
// 2. 先压住模型的话：工具结果照常实时推给页面，模型写的字先不推，整段写完核对数字再推；
// 3. 数字核对：话里的数字必须出自本轮工具交回的事实或用户说过的话，没过就换成兜底的话。

import {
  createAgentUIStream,
  createUIMessageStream,
  isToolUIPart,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { screenInput, type Sensitive } from "../understand/guard";
import type { ToolContext } from "../tools";
import { createAssistant, type AssistantOptions } from "./assistant";
import { finalizeReply, type FinalText } from "./finalize";
import { logTurn, summarizeTools, type TurnLog } from "./log";

export const MAX_INPUT_LENGTH = 300; // 和 /api/ask 一样：一句话够用了
export const MAX_HISTORY = 20; // 只带最近 20 条消息：本次会话的记忆，够用又不至于越聊越贵
export const CHAT_TIMEOUT_MS = 240_000; // 比价自己最多 150 秒（B42 后让它查完再给结果），留出主 Agent 前后几步的时间

const BLOCKED_NOTE = (what: Sensitive) =>
  `（这条消息里有${what}，已被拦下，原话没有发给模型）`;

export type Prepared =
  | {
      ok: true;
      messages: UIMessage[];
      latest: string;
      blocked: Sensitive | null; // 最新这条是否触发红线
      userText: string; // 本次会话里用户说过的所有话（拦下的不算），用来核对金额和数字
      userMessages: string[]; // 同上，一句一条
    }
  | { ok: false; error: string };

function textOf(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n");
}

// 整理页面发来的对话：只留最近的消息；用户消息只留文字，逐条过红线
export function prepareMessages(input: UIMessage[]): Prepared {
  const last = input.at(-1);
  if (!last || last.role !== "user")
    return { ok: false, error: "最后一条应该是用户的消息" };
  const latest = textOf(last).trim();
  if (!latest) return { ok: false, error: "请输入要问的问题" };
  if (latest.length > MAX_INPUT_LENGTH)
    return {
      ok: false,
      error: `问题太长了，请控制在 ${MAX_INPUT_LENGTH} 字以内`,
    };

  let recent = input.slice(-MAX_HISTORY);
  // 截断后从用户消息开始，免得开头是一条没头没尾的回答
  const firstUser = recent.findIndex((m) => m.role === "user");
  recent = recent.slice(Math.max(firstUser, 0));

  const said: string[] = [];
  let blocked: Sensitive | null = null;
  const messages = recent
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m, i, all): UIMessage => {
      if (m.role !== "user")
        // 上一轮被打断（关页面、超时）留下的半截工具调用不带：模型会因为"有调用没结果"报错
        return {
          ...m,
          parts: m.parts.filter(
            (part) =>
              !isToolUIPart(part) ||
              (part.state === "output-available" && !part.preliminary) ||
              part.state === "output-error",
          ),
        };
      const text = textOf(m);
      const guard = screenInput(text);
      if (i === all.length - 1) blocked = guard.blocked;
      if (guard.blocked)
        return {
          ...m,
          parts: [{ type: "text", text: BLOCKED_NOTE(guard.blocked) }],
        };
      said.push(text);
      return { ...m, parts: [{ type: "text", text }] };
    });
  return {
    ok: true,
    messages,
    latest,
    blocked,
    userText: said.join("\n"),
    userMessages: said,
  };
}

export interface ChatTurn {
  conversationId: string;
  messages: UIMessage[]; // 已经过 prepareMessages 整理
  blocked: Sensitive | null;
  userText: string;
  userMessages?: string[];
  latest: string;
  base: Omit<ToolContext, "userText">;
  options?: AssistantOptions & { timeoutMs?: number };
  onTurn?: (log: TurnLog) => void; // 脚本和评测拿这一轮的记录（原话、是否兜底、用时）
}

const FINAL_ID = "final-text";

// 算钱、查数据的工具。调它们那一步里模型写的字，是拿到结果之前写的（"我先查一下"），不给用户看
const DATA_TOOLS = new Set([
  "recommend_card",
  "card_progress",
  "campaign_rules",
  "compare_prices",
]);

export interface StepText {
  text: string;
  calledData: boolean; // 这一步调了算钱、查数据的工具
  calledChips?: boolean; // 这一步调了 quick_replies（给按钮）
}

// 挑出给用户看的话：拿到结果之后写的各步连起来（S2：比价没查到的说明和"点上面选渠道"分在两步，都要）。
// 写了话又给了按钮的那一步，回答就算写完了，后面再写的不要（B45：给完按钮又把前面的话重复了一遍）。
// 都没有的话（比如问句和工具写在同一步、下一步没写字），退回最后一段写了字的那一步
export function pickText(steps: StepText[]): string {
  const done = steps.findIndex(
    (s) => !s.calledData && s.calledChips && s.text.trim(),
  );
  const after = (done >= 0 ? steps.slice(0, done + 1) : steps)
    .filter((s) => !s.calledData && s.text.trim())
    .map((s) => s.text.trim());
  if (after.length) return after.join("\n");
  return steps.findLast((s) => s.text.trim())?.text.trim() ?? "";
}
const FAILED_TEXT = "这次没答上来，请再问一次。";

function writeText(write: (chunk: UIMessageChunk) => void, text: string) {
  write({ type: "text-start", id: FINAL_ID });
  write({ type: "text-delta", id: FINAL_ID, delta: text });
  write({ type: "text-end", id: FINAL_ID });
}

export function chatStream(turn: ChatTurn): ReadableStream<UIMessageChunk> {
  return createUIMessageStream({
    execute: async ({ writer }) => {
      const started = Date.now();
      const at = new Date().toISOString();

      // 第 1 关：红线。最新这条触发了，就不调模型，直接回固定的话
      if (turn.blocked) {
        writer.write({ type: "start" });
        writeText(writer.write, screenInput(turn.latest).reply!);
        writer.write({ type: "finish" });
        const log: TurnLog = {
          at,
          conversationId: turn.conversationId,
          blocked: turn.blocked,
        };
        turn.onTurn?.(log);
        await logTurn(log);
        return;
      }

      const ctx: ToolContext = {
        ...turn.base,
        userText: turn.userText,
        userMessages: turn.userMessages,
      };
      const { agent, records, model, grounds } = createAssistant(
        ctx,
        turn.options,
      );
      const tokens = { input: 0, output: 0 };
      // 每一步模型写的字，以及这一步有没有调算钱、查数据的工具
      const steps: StepText[] = [{ text: "", calledData: false }];
      let raw = "";
      let final: FinalText | null = null;
      let error: string | undefined;

      const finish = async () => {
        raw = pickText(steps);
        // 出错了、模型也没写出字：直说没答上来，不假装是"没把握"
        final =
          error && !raw && records.length === 0
            ? {
                text: FAILED_TEXT,
                usedRewrite: false,
                usedFallback: true,
                problems: { unknownNumbers: [], foreignWords: [] },
                tokens: { input: 0, output: 0 },
              }
            : await finalizeReply(
                raw,
                records,
                [turn.userText, ...grounds],
                model,
              );
        tokens.input += final.tokens.input;
        tokens.output += final.tokens.output;
        writeText(writer.write, final.text);
      };

      try {
        const stream = await createAgentUIStream({
          agent,
          uiMessages: turn.messages,
          timeout: turn.options?.timeoutMs ?? CHAT_TIMEOUT_MS,
          onStepEnd: (step) => {
            tokens.input += step.usage.inputTokens ?? 0;
            tokens.output += step.usage.outputTokens ?? 0;
          },
          onError: (e) => {
            error = e instanceof Error ? e.message : String(e);
            return FAILED_TEXT;
          },
        });
        for await (const chunk of stream) {
          // 第 2 关：模型的字先压住，按步记下来，最后再挑
          const step = steps[steps.length - 1];
          if (chunk.type === "start-step")
            steps.push({ text: "", calledData: false });
          if (chunk.type === "text-delta") step.text += chunk.delta;
          if (
            (chunk.type === "tool-input-start" ||
              chunk.type === "tool-input-available") &&
            DATA_TOOLS.has(chunk.toolName)
          )
            step.calledData = true;
          if (
            chunk.type === "tool-input-available" &&
            chunk.toolName === "quick_replies"
          )
            step.calledChips = true;
          if (
            chunk.type === "text-start" ||
            chunk.type === "text-delta" ||
            chunk.type === "text-end"
          )
            continue;
          // 第 3 关：整段写完（收尾前）再核对数字、推给页面
          if (chunk.type === "finish" && !final) await finish();
          writer.write(chunk);
        }
        if (!final) await finish();
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        if (!final) {
          writer.write({ type: "start" });
          writeText(writer.write, FAILED_TEXT);
          writer.write({ type: "finish" });
        }
      }

      const done = final as FinalText | null;
      const log: TurnLog = {
        at,
        conversationId: turn.conversationId,
        userText: turn.latest,
        tools: summarizeTools(records),
        rawText: raw,
        finalText: done?.text,
        usedRewrite: done?.usedRewrite,
        rewrittenTo: done?.draft,
        usedFallback: done?.usedFallback,
        unknownNumbers: done?.problems.unknownNumbers,
        judgments: done?.problems.judgments,
        enrollment: done?.problems.enrollment,
        foreignWords: done?.problems.foreignWords,
        ms: Date.now() - started,
        tokens,
        ...(error ? { error } : {}),
      };
      turn.onTurn?.(log);
      await logTurn(log);
    },
  });
}
