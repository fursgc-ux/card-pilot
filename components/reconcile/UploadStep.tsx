"use client";

import ScreenshotGuide from "./ScreenshotGuide";

interface Props {
  onStart: (sourceLabel: string) => void;
  cardIds: string[];
  defaultCardId: string;
}

// 第一步：上传账单截图。隐私保护由系统完成，不需要用户自己处理
export default function UploadStep({ onStart, cardIds, defaultCardId }: Props) {
  return (
    <>
      <section className="surface px-5 py-6 text-center">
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
        <p className="mt-1 text-xs text-slate-500">只提取日期、商户、金额和返现，截图识别完立即删除</p>

        <label className="mt-5 inline-flex cursor-pointer items-center justify-center rounded-full bg-slate-900 px-6 py-2.5 text-sm font-medium text-white">
          选择截图
          {/* Mock 阶段：不读取、不上传截图内容，只用来进入下一步。
              接入后截图会发给视觉模型识别，只保留需要的字段，识别完立即删除 */}
          <input
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            onChange={(event) => {
              const count = event.target.files?.length ?? 0;
              event.target.value = "";
              if (count > 0) onStart(`已选 ${count} 张截图`);
            }}
          />
        </label>
        <button
          type="button"
          onClick={() => onStart("示例账单")}
          className="mt-3 block w-full text-xs text-slate-500 underline underline-offset-2"
        >
          手边没有截图？用示例账单试试
        </button>
      </section>

      <ScreenshotGuide cardIds={cardIds} defaultCardId={defaultCardId} />
    </>
  );
}
