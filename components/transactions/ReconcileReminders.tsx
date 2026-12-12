import Link from "next/link";
import SectionTitle from "@/components/SectionTitle";
import type { ReconcileReminder } from "@/lib/statement/remind";

// 该核对账单的提醒（M5 第 6 小步）：交易页顶部，对不上的在前。点"去核对"直接进核对页、卡已经选好
export default function ReconcileReminders({ items }: { items: ReconcileReminder[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <SectionTitle title="该核对账单了" count={items.length} />
      <ul className="surface divide-y divide-slate-100 px-4">
        {items.map((item) => (
          <li key={item.cardId}>
            <ReminderRow item={item} />
          </li>
        ))}
      </ul>
    </section>
  );
}

// 一条提醒：哪张卡、为什么、去核对。首页也用这一行
export function ReminderRow({ item }: { item: ReconcileReminder }) {
  return (
    <Link
      href={`/transactions/reconcile?card=${encodeURIComponent(item.cardId)}`}
      className="flex items-center gap-3 py-3.5"
    >
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${
          item.kind === "mismatch" ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-700"
        }`}
      >
        {item.kind === "mismatch" ? "对不上" : "该核对了"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-slate-900">{item.title}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{item.text}</span>
      </span>
      <span className="shrink-0 text-xs font-medium text-blue-600">去核对 ›</span>
    </Link>
  );
}
