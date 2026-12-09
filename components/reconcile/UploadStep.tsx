"use client";

import Link from "next/link";
import { cardById } from "@/lib/cards";
import CardPicker from "./CardPicker";
import ScreenshotGuide from "./ScreenshotGuide";

export const MAX_SCREENS = 5; // 和接口一致（lib/statement/http.ts）

interface Props {
  cardIds: string[];
  cardId: string | null; // 选的哪张卡
  onPickCard: (cardId: string) => void;
  onFiles: (files: File[]) => void;
  onSample: () => void;
  error: string | null; // 上一次没成功的原因
}

// 第一步：选卡、上传账单截图
export default function UploadStep({ cardIds, cardId, onPickCard, onFiles, onSample, error }: Props) {
  if (cardIds.length === 0) {
    return (
      <Link href="/cards" className="surface block px-4 py-5 text-center text-sm text-slate-500">
        卡包里还没有卡，先去添加你的卡 ›
      </Link>
    );
  }
  const bank = cardId ? cardById(cardId)?.bank : undefined;

  return (
    <>
      <CardPicker cardIds={cardIds} picked={cardId} onPick={onPickCard} />

      <section className="surface p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-100 text-slate-700">
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="m20.5 16-4.5-4.5L7 19.5" />
          </svg>
        </div>
        <p className="mt-3 text-base font-semibold">上传信用卡账单截图</p>
        <p className="mt-1 text-xs text-slate-500">
          一次最多 {MAX_SCREENS} 张。只读日期、商户、金额和返现，读完截图就丢掉，不保存
        </p>
        {error && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600">{error}</p>}

        {cardId ? (
          <label className="mt-5 inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-slate-900 px-6 text-sm font-medium text-white">
            选择截图
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              className="sr-only"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                if (files.length > 0) onFiles(files);
              }}
            />
          </label>
        ) : (
          <p className="mt-5 inline-flex h-10 items-center justify-center rounded-full bg-slate-100 px-6 text-sm text-slate-400">
            先在上面选是哪张卡
          </p>
        )}
        <button
          type="button"
          onClick={onSample}
          className="mt-3 block w-full text-xs text-slate-500 underline underline-offset-2"
        >
          手边没有截图？用示例账单试试
        </button>
      </section>

      {bank && <ScreenshotGuide bank={bank} />}
    </>
  );
}
