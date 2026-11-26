"use client";

import { useEffect, useRef, useState } from "react";
import { mockReply } from "@/lib/mock-assistant";
import type { ChatMessage } from "@/lib/types";
import BigPurchaseAnswerCard from "./BigPurchaseAnswerCard";
import DailyAnswerCard from "./DailyAnswerCard";
import VoiceButton from "./VoiceButton";

interface Props {
  examplePrompts: string[];
}

// Mock 阶段模拟的思考时间，接入真实模型后去掉
const MOCK_DELAY_MS = 600;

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

  return (
    <section className="flex flex-1 flex-col gap-3">
      {messages.length === 0 && (
        <p className="py-6 text-center text-sm text-slate-500">
          付款前说一句，比如商户和金额，帮你挑最省钱的卡
        </p>
      )}

      {messages.map((message) =>
        message.role === "user" ? (
          <div key={message.id} className="flex justify-end">
            <p className="max-w-[80%] rounded-2xl bg-slate-900 px-3 py-2 text-sm text-white">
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

      {/* 输入区吸在悬浮导航栏上方（导航栏约 80px 高） */}
      <div className="sticky bottom-[88px] mt-auto space-y-2 bg-canvas pt-2">
        <div className="flex gap-2">
          {examplePrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => send(prompt)}
              className="rounded-full bg-white px-3 py-1.5 text-xs text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
            >
              {prompt}
            </button>
          ))}
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send(input);
          }}
          className="surface flex items-center gap-1.5 rounded-full p-1.5"
        >
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder={listening ? "正在听，说完会自动停止…" : "在哪消费、多少钱，或者想买什么"}
            className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-slate-400"
          />
          <VoiceButton onTranscript={setInput} onListeningChange={setListening} />
          <button
            type="submit"
            disabled={thinking}
            className="shrink-0 whitespace-nowrap rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            发送
          </button>
        </form>
      </div>
    </section>
  );
}
