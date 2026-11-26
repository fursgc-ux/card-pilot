import Link from "next/link";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  lines: string[]; // 这次核对更新了什么，由 lib/reconcile.ts 算出
  fieldCount: number; // 保存了几条识别出的记录
  onRestart: () => void;
}

// 第四步：核对完成，告诉用户这次改了什么、截图已经删了
export default function DoneStep({ lines, fieldCount, onRestart }: Props) {
  return (
    <>
      <section className="surface p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </div>
        <p className="mt-3 text-base font-semibold">核对完成</p>
        <p className="mt-1 text-xs text-slate-500">截图已删除，只保存了识别出的 {fieldCount} 条记录</p>
      </section>

      <section>
        <SectionTitle title="这次核对更新了" />
        <ul className="surface divide-y divide-slate-100 px-4">
          {lines.map((line) => (
            <li key={line} className="flex gap-3 py-3.5 text-sm text-slate-700">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="space-y-2">
        <Link
          href="/transactions"
          className="block w-full rounded-full bg-slate-900 py-3 text-center text-sm font-medium text-white"
        >
          回到交易
        </Link>
        <button type="button" onClick={onRestart} className="w-full py-1 text-xs text-slate-500">
          再核对一份账单
        </button>
      </div>
    </>
  );
}
