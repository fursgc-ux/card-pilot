import { commonLastStep, guideForBank } from "@/data/bank-guides";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  bank: string; // 选的那张卡是哪家银行的（M5 第 4 小步起，跟着上面选的卡走，不用再单独切银行）
}

// 去哪里截图：告诉用户在对应银行 App 里怎么找到交易明细
export default function ScreenshotGuide({ bank }: Props) {
  const steps = [...guideForBank(bank).steps, commonLastStep];

  return (
    <section>
      <SectionTitle title={`去哪里截图 · ${bank}`} />
      <div className="surface p-4">
        <ol className="space-y-3.5">
          {steps.map((text, index) => (
            <li key={text} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                {index + 1}
              </span>
              <p className="pt-0.5 text-sm text-slate-700">{text}</p>
            </li>
          ))}
        </ol>

        <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
          银行 App 改版后按钮名称可能变化，以实际界面为准
        </p>
      </div>
    </section>
  );
}
