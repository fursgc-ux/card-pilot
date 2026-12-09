interface Props {
  sourceLabel: string; // 比如"已选 2 张截图"或"示例账单"
  step: number; // 正在进行第几步（从 0 开始）
}

// 核对的三个环节：先识别，再匹配，最后出报告。哪一步出错，后面都会跟着错
const STEPS = [
  "识别截图里的每一笔交易和返现",
  "和你的交易记录逐笔匹配（日期前后 3 天、金额相近）",
  "生成核对报告",
];

// 第二步：识别和匹配中。真截图：读完之前第一环一直转着，服务器交回报告后三环一起打勾；示例账单用定时器依次打勾
export default function AnalyzingStep({ sourceLabel, step }: Props) {
  return (
    <section className="surface p-4">
      <p className="text-base font-semibold">正在核对…</p>
      <p className="mt-0.5 text-xs text-slate-500">{sourceLabel}</p>
      <ol className="mt-5 space-y-4">
        {STEPS.map((text, index) => {
          const done = index < step;
          const current = index === step;
          return (
            <li key={text} className="flex items-center gap-3">
              {done ? (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                </span>
              ) : current ? (
                <span className="h-6 w-6 shrink-0 animate-spin rounded-full border-[2.5px] border-slate-200 border-t-slate-900" />
              ) : (
                <span className="h-6 w-6 shrink-0 rounded-full border-[2.5px] border-slate-200" />
              )}
              <span className={`text-sm ${done || current ? "text-slate-900" : "text-slate-400"}`}>{text}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
