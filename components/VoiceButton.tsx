"use client";

import { useRef, useState, useSyncExternalStore } from "react";

// 浏览器自带的语音识别（Web Speech API）。Chrome 和 iOS Safari 支持，免费，不用后端。
// 它不在 TypeScript 的标准类型里，这里只声明用到的部分。
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

type RecognitionConstructor = new () => Recognition;

function getRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

// 浏览器是否支持语音识别不会变化，所以订阅函数什么都不用做
const noopSubscribe = () => () => {};

interface Props {
  onTranscript: (text: string) => void;
  onListeningChange: (listening: boolean) => void;
}

export default function VoiceButton({ onTranscript, onListeningChange }: Props) {
  // 服务器上渲染时先当作支持，到浏览器里再按实际情况判断
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => getRecognitionConstructor() !== null,
    () => true,
  );
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<Recognition | null>(null);

  function updateListening(value: boolean) {
    setListening(value);
    onListeningChange(value);
  }

  function toggle() {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = getRecognitionConstructor();
    if (!Ctor) return;
    const recognition = new Ctor();
    recognition.lang = "zh-CN";
    recognition.interimResults = true; // 边说边出字
    recognition.continuous = false; // 说完一句自动停止
    recognition.onresult = (event) => {
      const text = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join("");
      onTranscript(text);
    };
    recognition.onend = () => updateListening(false);
    recognition.onerror = () => updateListening(false);
    recognitionRef.current = recognition;
    recognition.start();
    updateListening(true);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!supported}
      aria-label={listening ? "停止语音输入" : "语音输入"}
      title={supported ? "语音输入" : "当前浏览器不支持语音输入，可以用键盘上的麦克风"}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border ${
        listening
          ? "animate-pulse border-red-500 bg-red-500 text-white"
          : "border-slate-300 bg-white text-slate-700"
      } disabled:opacity-40`}
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
      </svg>
    </button>
  );
}
