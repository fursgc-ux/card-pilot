import { formatMoney, type Money } from "@/lib/money";

interface Props {
  saved: Money;
  expectedCashback: Money;
}

export default function OverviewCard({ saved, expectedCashback }: Props) {
  return (
    <section className="grid grid-cols-2 gap-3 rounded-2xl bg-slate-900 p-4 text-white">
      <div>
        <p className="text-xs text-slate-300">本月已省</p>
        <p className="mt-1 text-2xl font-semibold">{formatMoney(saved)}</p>
      </div>
      <div>
        <p className="text-xs text-slate-300">已报名活动还能拿</p>
        <p className="mt-1 text-2xl font-semibold">{formatMoney(expectedCashback)}</p>
      </div>
    </section>
  );
}
