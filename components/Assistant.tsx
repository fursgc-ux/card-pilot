"use client";

import { useEffect, useRef, useState } from "react";
import { mockReply } from "@/lib/mock-assistant";
import type { ChatMessage, Intent } from "@/lib/types";
import BigPurchaseAnswerCard from "./BigPurchaseAnswerCard";
import Composer from "./Composer";
import DailyAnswerCard from "./DailyAnswerCard";

interface Props {
  examplePrompts: { text: string; intent: Intent }[];
}

// Mock 阶段模拟的思考时间，接入真实模型后去掉
const MOCK_DELAY_MS = 600;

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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, thinking]);

  function send(text: string) {
    const question = text.trim();
    if (!question || thinking) return;

    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", text: question };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    setThinking(true);

    setTimeout(() => {
      const reply: ChatMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        answer: mockReply(question),
      };
      setMessages((prev) => [...prev, reply]);
      setThinking(false);
    }, MOCK_DELAY_MS);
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
        <h2 className="text-center text-[22px] font-semibold tracking-tight">这笔怎么付最划算？</h2>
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
        ) : message.answer?.kind === "big_purchase" ? (
          <BigPurchaseAnswerCard key={message.id} answer={message.answer} />
        ) : message.answer ? (
          <DailyAnswerCard key={message.id} answer={message.answer} />
        ) : null,
      )}

      {thinking && <p className="text-sm text-slate-500">正在计算最省钱的刷法…</p>}
      <div ref={bottomRef} />

      <div className="sticky bottom-[var(--nav-space)] mt-auto bg-canvas pt-2">{composer}</div>
    </section>
  );
}
