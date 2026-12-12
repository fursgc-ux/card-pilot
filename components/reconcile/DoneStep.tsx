import Link from "next/link";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  lines: string[]; // 改了什么，一条一句话（真核对由服务器交回，示例账单由 lib/reconcile.ts 算）
  applied: boolean; // 真的改进了交易记录（示例账单不改）
  onRestart: () => void;
}

// 第四步：核对完成，告诉用户改了什么（M5 第 5 小步起真的写进记录；示例账单照实说没改）
export default function DoneStep({ lines, applied, onRestart }: Props) {
  return (
    <>
      <section className="surface p-6 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500 text-white">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </div>
        <p className="mt-3 text-base font-semibold">核对完成</p>
        <p className="mt-1 text-xs text-slate-500">截图读完就丢了，没有保存</p>
      </section>

      <section>
        <SectionTitle title={applied ? "改了这些" : "你确认的结果"} />
        <ul className="surface divide-y divide-slate-100 px-4">
          {lines.map((line) => (
            <li key={line} className="flex gap-3 py-3.5 text-sm text-slate-700">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        {!applied && <p className="mt-2.5 px-1 text-xs text-slate-400">这是示例账单，没有改你的交易记录</p>}
      </section>

      <div className="space-y-2">
        <Link
          href="/transactions"
          className="flex h-11 w-full items-center justify-center rounded-full bg-slate-900 text-sm font-medium text-white"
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
