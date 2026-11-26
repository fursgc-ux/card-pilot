import { formatMoney } from "@/lib/money";
import type { ReconcileDecision, ReconcileItem } from "@/lib/types";

interface Props {
  item: ReconcileItem; // 返现对不上，或者漏记的一笔
  decision: ReconcileDecision | undefined;
  onDecide: (decision: ReconcileDecision) => void;
}

// 不同情况给用户的两个选项
const OPTIONS: Record<"mismatch" | "missing_record", { value: ReconcileDecision; label: string }[]> = {
  mismatch: [
    { value: "not_yet", label: "返现还没到账" },
    { value: "out_of_scope", label: "这家不在活动范围" },
  ],
  missing_record: [
    { value: "add", label: "补进交易记录" },
    { value: "ignore", label: "忽略这笔" },
  ],
};

// 需要用户确认的一笔：系统给出原因推测，最后由用户拍板
export default function ConfirmItem({ item, decision, onDecide }: Props) {
  if (item.result === "match") return null;
  const isMismatch = item.result === "mismatch";

  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium text-slate-900">{item.merchant}</p>
        <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(item.spend)}</p>
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <p className="truncate text-xs text-slate-500">
          {item.date}
          {item.expectedCashback &&
            ` · 预计返 ${formatMoney(item.expectedCashback)} · 账单返 ${formatMoney(item.actualCashback)}`}
        </p>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${
            isMismatch ? "bg-red-50 text-red-600" : "bg-sky-50 text-sky-700"
          }`}
        >
          {isMismatch ? "返现对不上" : "漏记"}
        </span>
      </div>

      <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">{item.note}</p>

      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {OPTIONS[item.result].map((option) => {
          const selected = decision === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onDecide(option.value)}
              className={`rounded-full py-2.5 text-[13px] font-medium transition-colors ${
                selected ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-700"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </li>
  );
}
