import type { BigPurchaseAnswer } from "@/lib/types";

interface Props {
  answer: BigPurchaseAnswer;
}

export default function BigPurchaseAnswerCard({ answer }: Props) {
  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-base font-semibold text-slate-900">购买 {answer.item} 的省钱方案</p>

      <section>
        <p className="mb-1 text-sm font-medium text-emerald-700">卡内权益（确定）</p>
        <ul className="space-y-2">
          {answer.cardBenefits.map((item) => (
            <li key={item.title} className="text-sm">
              <p className="font-medium text-slate-800">{item.title}</p>
              <p className="text-slate-600">{item.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <p className="mb-1 text-sm font-medium text-amber-700">外部优惠（需核实）</p>
        <ul className="space-y-2">
          {answer.externalDeals.map((item) => (
            <li key={item.title} className="text-sm">
              <p className="font-medium text-slate-800">{item.title}</p>
              <p className="text-slate-600">{item.detail}</p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <p className="mb-1 text-sm font-medium text-slate-900">综合方案</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
          {answer.plan.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
