"use client";

import { useEffect, useRef, useState } from "react";
import type { AgentAnswer } from "@/lib/agent/types";
import type { Answer, ChatMessage, Intent } from "@/lib/types";
import AgentCompareCard from "./AgentCompareCard";
import BigPurchaseAnswerCard from "./BigPurchaseAnswerCard";
import Composer from "./Composer";
import DailyAnswerCard from "./DailyAnswerCard";

interface Props {
  examplePrompts: { text: string; intent: Intent }[];
}

// 问答接口发来的两种消息
type AskEvent =
  | { type: "card"; card: Answer; agent?: boolean }
  | {
      type: "final";
      kind: string;
      text: string;
      usedTemplate: boolean;
      agent?: boolean;
    };

// 联网比价接口发来的三种消息（app/api/agent/route.ts）
type AgentEvent =
  | { type: "progress"; text: string }
  | { type: "agent"; answer: AgentAnswer }
  | { type: "agent_failed"; reply: string };

const AGENT_FAILED = "联网比价这次没查到，先按上面的方案刷卡。";

// 读一行一个 JSON 的流，每读到一行交给 onEvent
async function readLines<T>(response: Response, onEvent: (event: T) => void) {
  const reader = response
    .body!.pipeThrough(new TextDecoderStream())
    .getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let newline;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as T);
    }
  }
}

// 示例问题前的小图标：日常消费用购物车，大额购物用星星
function PromptIcon({ intent }: { intent: Intent }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-slate-700"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {intent === "daily" ? (
        <>
          <path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L20.5 8H6" />
          <circle cx="9.5" cy="19.5" r="1" />
          <circle cx="17" cy="19.5" r="1" />
        </>
      ) : (
        <path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9z" />
      )}
    </svg>
  );
}

export default function Assistant({ examplePrompts }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [listening, setListening] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  // 上一次系统反问了什么：用户下一句多半是在回答它，要和原来的问题一起发（B28）
  const pendingAsk = useRef<{ question: string; askBack: string } | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinking]);

  // 把一条助手消息更新成新内容；还没有这条就加上
  function upsert(id: string, patch: Partial<ChatMessage>) {
    setMessages((prev) =>
      prev.some((m) => m.id === id)
        ? prev.map((m) => (m.id === id ? { ...m, ...patch } : m))
        : [...prev, { id, role: "assistant", ...patch }],
    );
  }

  // 购物咨询：方案卡一出来就去联网比价，结果作为一条新消息跟在后面（第 6b 步）。
  // 不等解释写完，能早一两秒开始；比价慢了或出错，上面的方案卡照样在
  async function startAgent(question: string) {
    const id = crypto.randomUUID();
    upsert(id, {
      agent: { status: "running", progress: "正在联网查各家的价格…" },
    });
    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      if (!response.ok || !response.body) throw new Error();
      let finished = false;
      await readLines<AgentEvent>(response, (event) => {
        if (event.type === "progress")
          upsert(id, { agent: { status: "running", progress: event.text } });
        else {
          finished = true;
          upsert(id, {
            agent:
              event.type === "agent"
                ? { status: "done", progress: "", answer: event.answer }
                : { status: "failed", progress: "", reply: event.reply },
          });
        }
      });
      if (!finished) throw new Error();
    } catch {
      upsert(id, {
        agent: { status: "failed", progress: "", reply: AGENT_FAILED },
      });
    }
  }

  // 问答接口一行一个 JSON：先来结论卡（card），再来核对过的解释（final），见 app/api/ask/route.ts
  function handle(
    id: string,
    event: AskEvent,
    question: string,
    agentQuestion: string,
  ) {
    if (event.type === "card") {
      upsert(id, { answer: event.card, pending: true, withAgent: event.agent });
      setThinking(false);
      if (event.agent) void startAgent(agentQuestion);
    } else {
      upsert(id, { text: event.text, pending: false });
      // 反问、或者"先看看"之后请用户补充：用户下一句多半是在补充，要和原来的问题一起理解。
      // 购物咨询（agent）不算：它自己去联网查了，没有请用户补充。第 6b 步试用时，
      // 问完 AirPods 再问 Coach，Coach 被当成了补充，联网比价查的还是 AirPods（B35）
      const waiting =
        event.kind === "反问" || (event.kind === "待补充" && !event.agent);
      pendingAsk.current = waiting ? { question, askBack: event.text } : null;
    }
  }

  async function send(text: string) {
    const question = text.trim();
    if (!question || thinking) return;

    const userMessage: ChatMessage = {
      id: crypto.randomUUID(),
      role: "user",
      text: question,
    };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setThinking(true);

    const id = crypto.randomUUID();
    // 上一次是反问的话，这句是在回答它：带上原来的问题；反问只管下一句，用过就清掉
    const previous = pendingAsk.current;
    pendingAsk.current = null;
    // 如果这次又被反问，"原来的问题"要把这句补充也带上
    const fullQuestion = previous
      ? `${previous.question}；${question}`
      : question;
    // 交给联网比价的问题：分清哪句是之前问的、哪句是刚补充的，
    // 补充本身是个新问题时，Agent 只按补充来查（lib/agent/prompt.ts）
    const agentQuestion = previous
      ? `之前的问题：${previous.question}\n用户补充：${question}`
      : question;
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          previous ? { text: question, previous } : { text: question },
        ),
      });
      if (!response.ok || !response.body) {
        const error = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        upsert(id, { text: error?.error ?? "暂时连不上，稍后再试一次。" });
        return;
      }
      await readLines<AskEvent>(response, (event) =>
        handle(id, event, fullQuestion, agentQuestion),
      );
    } catch {
      upsert(id, { text: "暂时连不上，稍后再试一次。", pending: false });
    } finally {
      setThinking(false);
    }
  }

  const composer = (
    <Composer
      value={input}
      onChange={setInput}
      onSubmit={() => send(input)}
      thinking={thinking}
      listening={listening}
      onListeningChange={setListening}
    />
  );

  // 还没开始聊：标题 + 大输入框 + 示例问题，整块靠下，最后一条示例问题贴着底部导航栏
  if (messages.length === 0) {
    return (
      <section className="flex flex-1 flex-col justify-end pt-4">
        <h2 className="text-center text-[22px] font-semibold tracking-tight">
          这笔怎么付最划算？
        </h2>
        <div className="mt-4">{composer}</div>
        <ul className="mt-3">
          {examplePrompts.map((prompt) => (
            <li key={prompt.text}>
              <button
                type="button"
                onClick={() => send(prompt.text)}
                className="flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left text-sm text-slate-600 active:bg-slate-200/60"
              >
                <PromptIcon intent={prompt.intent} />
                {prompt.text}
              </button>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  // 开始聊之后：对话往下排，输入框吸在悬浮导航栏上方
  return (
    <section className="flex flex-1 flex-col gap-3">
      {messages.map((message) =>
        message.role === "user" ? (
          <div key={message.id} className="flex justify-end">
            <p className="max-w-[80%] rounded-2xl rounded-br-md bg-slate-900 px-3.5 py-2 text-sm text-white">
              {message.text}
            </p>
          </div>
        ) : (
          <div key={message.id} className="flex flex-col gap-3">
            {message.answer?.kind === "big_purchase" && (
              <BigPurchaseAnswerCard
                answer={message.answer}
                withAgent={message.withAgent}
              />
            )}
            {message.answer?.kind === "daily" && (
              <DailyAnswerCard answer={message.answer} />
            )}
            {message.agent && <AgentCompareCard state={message.agent} />}
            {message.pending && (
              <p className="text-sm text-slate-500">正在写推荐理由…</p>
            )}
            {message.text && (
              <p className="surface max-w-[92%] whitespace-pre-wrap px-4 py-3 text-sm leading-relaxed text-slate-700">
                {message.text}
              </p>
            )}
          </div>
        ),
      )}

      {thinking && (
        <p className="text-sm text-slate-500">正在计算最省钱的刷法…</p>
      )}
      <div ref={bottomRef} />

      <div className="sticky bottom-[var(--nav-space)] mt-auto bg-canvas pt-2">
        {composer}
      </div>
    </section>
  );
}
