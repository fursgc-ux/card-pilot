import type { BigPurchaseAnswer } from "@/lib/types";

interface Props {
  answer: BigPurchaseAnswer;
}

// 一组信息：小标题 + 可信度标签 + 条目
function Group({
  title,
  tag,
  tagStyle,
  items,
}: {
  title: string;
  tag: string;
  tagStyle: string;
  items: { title: string; detail: string }[];
}) {
  return (
    <section className="py-3.5">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${tagStyle}`}>{tag}</span>
      </div>
      <ul className="mt-2.5 space-y-2.5">
        {items.map((item) => (
          <li key={item.title}>
            <p className="text-sm text-slate-800">{item.title}</p>
            <p className="mt-0.5 text-xs text-slate-500">{item.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

// 大额购物的回答：卡内权益（确定）和外部优惠（需核实）分开放，最后给一份综合方案
export default function BigPurchaseAnswerCard({ answer }: Props) {
  return (
    <div className="surface px-4 pt-4">
      <p className="text-[15px] font-semibold text-slate-900">{answer.title}</p>
      {answer.subtitle && <p className="mt-0.5 text-xs text-slate-500">{answer.subtitle}</p>}

      <div className="mt-1 divide-y divide-slate-100">
        <Group
          title="卡内权益"
          tag="确定"
          tagStyle="bg-emerald-50 text-emerald-700"
          items={answer.cardBenefits}
        />
        {answer.externalDeals.length > 0 ? (
          <Group
            title="外部优惠"
            tag="需核实"
            tagStyle="bg-slate-100 text-slate-500"
            items={answer.externalDeals}
          />
        ) : (
          // 外部优惠要联网比价，第 6 步做；先说清楚，免得用户以为没有
          <section className="py-3.5">
            <p className="text-sm font-semibold text-slate-900">外部优惠</p>
            <p className="mt-1 text-xs text-slate-500">教育优惠、各家比价要联网查，下一版加上</p>
          </section>
        )}
        <section className="py-3.5">
          <p className="text-sm font-semibold text-slate-900">综合方案</p>
          {/* 和核对页截图指引同样的编号样式 */}
          <ol className="mt-2.5 space-y-2.5">
            {answer.plan.map((step, index) => (
              <li key={step} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                  {index + 1}
                </span>
                <p className="pt-0.5 text-sm text-slate-700">{step}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
