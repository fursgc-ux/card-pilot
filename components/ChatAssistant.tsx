"use client";

// 对话式助手（M3 第 6 步重构第 4 小步）：接 /api/chat 的主 Agent，用 AI SDK 页面端的 useChat。
// 先放在 /chat 试用；评测追平旧版后（第 5 小步，2026-12-05）换上首页，旧的一问一答助手删掉。
//
// 一条助手消息由几"部分"组成，按顺序画：
// - 工具结果 → 卡片：算卡（日常卡 / 方案卡）、联网比价（先显示进度，查完换成比价卡）；
// - 快捷选项 → 一排按钮，只在最新一条消息下面显示，点了就当用户发了这句话；
// - 模型的话 → 气泡（服务器核对完数字才发来，所以总在卡片后面）。
// 查进度、问规则这两个工具不出卡片，用户看的是模型照抄出来的数。

import { useChat } from "@ai-sdk/react";
import { isToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import type { AgentAnswer } from "@/lib/agent/types";
import type { ToolOutput } from "@/lib/tools/types";
import type { AgentState, Answer } from "@/lib/types";
import AgentCompareCard from "./AgentCompareCard";
import BigPurchaseAnswerCard from "./BigPurchaseAnswerCard";
import Composer from "./Composer";
import DailyAnswerCard from "./DailyAnswerCard";

interface Props {
  examplePrompts: { text: string }[];
  frequentMerchants: string[];
}

type ToolPart = {
  type: string;
  state: string;
  preliminary?: boolean;
  output?: unknown;
};

const COMPARE_FAILED = "联网比价这次没查到价格。";

// 联网比价这一部分现在是什么状态：还在查（带最新进度）、查到了、没查到
function compareState(part: ToolPart): AgentState {
  if (part.state === "output-error")
    return { status: "failed", progress: "", reply: COMPARE_FAILED };
  if (part.state !== "output-available" || part.preliminary) {
    const progress = (part.output as { progress?: string } | undefined)
      ?.progress;
    return {
      status: "running",
      progress: progress ?? "正在联网查各家的价格…",
    };
  }
  const card = (part.output as ToolOutput | undefined)?.card as
    AgentAnswer | null | undefined;
  return card?.kind === "agent_compare"
    ? { status: "done", progress: "", answer: card }
    : { status: "failed", progress: "", reply: COMPARE_FAILED };
}

const skipped = (part: ToolPart) =>
  (part.output as ToolOutput | undefined)?.skipped === true;

function ToolCard({ part, withAgent }: { part: ToolPart; withAgent: boolean }) {
  // 代码校验后没执行的（用户没问在哪买却要比价，B47）不画
  if (skipped(part)) return null;
  if (part.type === "tool-compare_prices")
    return <AgentCompareCard state={compareState(part)} />;
  if (part.type !== "tool-recommend_card") return null;
  if (part.state !== "output-available")
    return <p className="text-sm text-slate-500">正在计算最省钱的刷法…</p>;
  const card = (part.output as ToolOutput | undefined)?.card as
    Answer | null | undefined;
  if (card?.kind === "daily") return <DailyAnswerCard answer={card} />;
  if (card?.kind === "big_purchase")
    return <BigPurchaseAnswerCard answer={card} withAgent={withAgent} />;
  return null;
}

function AssistantMessage({
  message,
  latest,
  busy,
  onChoose,
}: {
  message: UIMessage;
  latest: boolean;
  busy: boolean;
  onChoose: (text: string) => void;
}) {
  // 联网比价放在最后：它要几十秒，先给的方案卡在上面，比价卡跟在下面（和第 6b 步一样）
  const tools = (message.parts.filter(isToolUIPart) as ToolPart[]).sort(
    (a, b) =>
      Number(a.type === "tool-compare_prices") -
      Number(b.type === "tool-compare_prices"),
  );
  const withAgent = tools.some(
    (p) => p.type === "tool-compare_prices" && !skipped(p),
  );
  const text = message.parts
    .flatMap((p) => (p.type === "text" ? [p.text] : []))
    .join("")
    .trim();
  // 按钮来自两处：模型调的 quick_replies，和算卡工具在缺"门店还是网上"时直接给的；去重
  const chips = [
    ...new Set(
      tools
        .filter((p) => p.state === "output-available" && !p.preliminary)
        .flatMap((p) => {
          const out = p.output as {
            options?: string[];
            quickReplies?: string[];
          };
          return p.type === "tool-quick_replies"
            ? (out.options ?? [])
            : (out.quickReplies ?? []);
        }),
    ),
  ];
  // 工具都跑完了、话还没到：服务器正在核对模型写的话
  const writing =
    latest &&
    busy &&
    !text &&
    tools.length > 0 &&
    tools.every((p) => p.state === "output-available" && !p.preliminary);

  return (
    <div className="flex flex-col gap-3">
      {tools.map((part, i) => (
        <ToolCard key={i} part={part} withAgent={withAgent} />
      ))}
      {writing && <p className="text-sm text-slate-500">正在写推荐理由…</p>}
      {text && (
        <p className="surface max-w-[92%] whitespace-pre-wrap px-4 py-3 text-sm leading-relaxed text-slate-700">
          {text}
        </p>
      )}
      {latest && !busy && chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => onChoose(chip)}
              className="h-9 rounded-full bg-white px-4 text-sm text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.08)] active:bg-slate-100"
            >
              {chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ChatAssistant({
  examplePrompts,
  frequentMerchants,
}: Props) {
  const { messages, sendMessage, status, error, clearError } = useChat();
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    clearError();
    setInput("");
    void sendMessage({ text: question });
  }

  // 常去商户：点一下把商户名填进输入框，接着打金额就能发
  function pickMerchant(name: string) {
    setInput(`${name} `);
    inputRef.current?.focus();
  }

  const composer = (
    <Composer
      value={input}
      onChange={setInput}
      onSubmit={() => send(input)}
      thinking={busy}
      listening={listening}
      onListeningChange={setListening}
      inputRef={inputRef}
    />
  );

  const merchants = (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {frequentMerchants.map((name) => (
        <button
          key={name}
          type="button"
          onClick={() => pickMerchant(name)}
          className="h-8 shrink-0 rounded-full bg-white px-3.5 text-xs text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.08)] active:bg-slate-100"
        >
          {name}
        </button>
      ))}
    </div>
  );

  // 还没开始聊：标题 + 常去商户 + 输入框 + 示例问题
  if (messages.length === 0)
    return (
      <section className="flex flex-1 flex-col justify-end pt-4">
        <h2 className="text-center text-[22px] font-semibold tracking-tight">
          这笔怎么付最划算？
        </h2>
        <div className="mt-4 flex flex-col gap-2.5">
          {merchants}
          {composer}
        </div>
        <ul className="mt-3">
          {examplePrompts.map((prompt) => (
            <li key={prompt.text}>
              <button
                type="button"
                onClick={() => send(prompt.text)}
                className="w-full rounded-2xl px-4 py-2.5 text-left text-sm text-slate-600 active:bg-slate-200/60"
              >
                {prompt.text}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  const last = messages.at(-1);
  return (
    <section className="flex flex-1 flex-col gap-3">
      {messages.map((message) =>
        message.role === "user" ? (
          <div key={message.id} className="flex justify-end">
            <p className="max-w-[80%] rounded-2xl rounded-br-md bg-slate-900 px-3.5 py-2 text-sm text-white">
              {message.parts
                .flatMap((p) => (p.type === "text" ? [p.text] : []))
                .join("")}
            </p>
          </div>
        ) : (
          <AssistantMessage
            key={message.id}
            message={message}
            latest={message.id === last?.id}
            busy={busy}
            onChoose={send}
          />
        ),
      )}

      {status === "submitted" && (
        <p className="text-sm text-slate-500">正在想…</p>
      )}
      {error && (
        <p className="text-sm text-red-600">暂时连不上，稍后再试一次。</p>
      )}
      <div ref={bottomRef} />

      <div className="sticky bottom-[var(--nav-space)] mt-auto flex flex-col gap-2 bg-canvas pt-2">
        {!busy && merchants}
        {composer}
      </div>
    </section>
  );
}
