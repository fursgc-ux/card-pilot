"use client";

import type { Ref } from "react";
import VoiceButton from "./VoiceButton";

interface Props {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  thinking: boolean;
  listening: boolean;
  onListeningChange: (listening: boolean) => void;
  inputRef?: Ref<HTMLInputElement>; // 外面要让输入框获得焦点时用（常去商户）
}

// 胶囊形输入框：文字输入 + 语音按钮 + 圆形发送按钮
export default function Composer({
  value,
  onChange,
  onSubmit,
  thinking,
  listening,
  onListeningChange,
  inputRef,
}: Props) {
  const canSend = value.trim().length > 0 && !thinking;

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
      className="flex h-14 items-center gap-1 rounded-full border border-slate-200/70 bg-white pl-5 pr-2 shadow-[0_10px_30px_-12px_rgba(15,23,42,0.18)]"
    >
      <input
        ref={inputRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={listening ? "正在听，说完会自动停止…" : "说说在哪消费、多少钱，或想买什么"}
        className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-slate-400"
      />
      <VoiceButton onTranscript={onChange} onListeningChange={onListeningChange} />
      <button
        type="submit"
        disabled={!canSend}
        aria-label="发送"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-white transition-colors disabled:bg-slate-200 disabled:text-slate-400"
      >
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5M6 11l6-6 6 6" />
        </svg>
      </button>
    </form>
  );
}
