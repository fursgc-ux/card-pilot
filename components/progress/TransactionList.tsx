import { formatMoney } from "@/lib/money";
import type { TransactionRecord, TransactionSource, TransactionStatus } from "@/lib/types";

const SOURCE_LABEL: Record<TransactionSource, string> = {
  apple_pay: "Apple Pay",
  sms: "短信",
  manual: "手动",
};

const STATUS_LABEL: Record<TransactionStatus, string> = {
  pending: "待确认",
  confirmed: "已确认",
  reconciled: "已核对",
};

const STATUS_STYLE: Record<TransactionStatus, string> = {
  pending: "bg-slate-100 text-slate-600",
  confirmed: "bg-sky-100 text-sky-800",
  reconciled: "bg-emerald-100 text-emerald-800",
};

interface Props {
  items: TransactionRecord[];
}

export default function TransactionList({ items }: Props) {
  return (
    <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
      {items.map((tx) => (
        <li key={tx.id} className="space-y-1 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm font-medium text-slate-800">{tx.merchant}</p>
            <p className="shrink-0 text-sm font-medium text-slate-900">{formatMoney(tx.spend)}</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              {tx.date} · {tx.cardName} · {SOURCE_LABEL[tx.source]}
            </p>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[tx.status]}`}>
              {STATUS_LABEL[tx.status]}
            </span>
          </div>
          <p className="text-xs text-slate-600">{tx.cashbackNote}</p>
        </li>
      ))}
    </ul>
  );
}
