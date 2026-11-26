import { formatMoney, type Money } from "@/lib/money";

interface Props {
  saved: Money;
  expectedCashback: Money;
}

// 本月总览：左边是已经省下的，右边是已报名活动还能拿的
export default function OverviewCard({ saved, expectedCashback }: Props) {
  return (
    <section className="surface grid grid-cols-2 divide-x divide-slate-100 py-3">
      <div className="px-4">
        <p className="text-[11px] text-slate-500">本月已省</p>
        <p className="mt-0.5 text-xl font-semibold leading-tight tracking-tight tabular-nums">
          {formatMoney(saved)}
        </p>
      </div>
      <div className="px-4">
        <p className="text-[11px] text-slate-500">已报名活动还能拿</p>
        <p className="mt-0.5 text-xl font-semibold leading-tight tracking-tight tabular-nums">
          {formatMoney(expectedCashback)}
        </p>
      </div>
    </section>
  );
}
