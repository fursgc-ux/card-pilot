import { formatMoney } from "@/lib/money";
import type { ReconcileDecision, ReconcileItem } from "@/lib/types";

interface Props {
  item: ReconcileItem; // 返现对不上、漏记、或者账单上没有的一笔
  decision: ReconcileDecision | undefined;
  onDecide: (decision: ReconcileDecision) => void;
}

type Option = { value: ReconcileDecision; label: string };

// 不同情况给用户的选项
function optionsFor(item: ReconcileItem): Option[] {
  if (item.result === "missing_record")
    return [
      { value: "add", label: "补进交易记录" },
      { value: "ignore", label: "忽略这笔" },
    ];
  if (item.result === "record_only")
    // 项目主人定（2026-12-09）：列出来让用户选，不自动删
    return [
      { value: "wait", label: "还没入账，等等再看" },
      { value: "remove", label: "记错了，删掉" },
    ];
  // 返少了（M5 第 5 小步）：三个选项，代码查出的最可能原因对应的那个排第一。
  // 到账期 → 还没到账；额度、资金池、报名 → 这笔不返；类别 → 不在活动范围
  if (item.reasons) {
    const all: Option[] = [
      { value: "not_yet", label: "还没到账" },
      { value: "accept", label: "这笔不返" },
      { value: "out_of_scope", label: "不在活动范围" },
    ];
    const kind = item.reasons[0]?.kind;
    const lead = kind === "category" ? "out_of_scope" : !kind || kind === "timing" ? "not_yet" : "accept";
    return [all.find((o) => o.value === lead)!, ...all.filter((o) => o.value !== lead)];
  }
  // 返多了、预计不返却返了：没什么要选的，知道就行
  return [{ value: "ignore", label: "知道了" }];
}

const TAGS: Record<Exclude<ReconcileItem["result"], "match">, { text: string; style: string }> = {
  mismatch: { text: "返现对不上", style: "bg-red-50 text-red-600" },
  missing_record: { text: "漏记", style: "bg-sky-50 text-sky-700" },
  record_only: { text: "账单上没有", style: "bg-slate-100 text-slate-600" },
};

const COLS: Record<number, string> = { 1: "grid-cols-1", 2: "grid-cols-2", 3: "grid-cols-3" };

// 返现那一小行：预计返多少、账单返了多少
function cashbackLine(item: ReconcileItem): string {
  if (item.result !== "mismatch") return "";
  const want = item.expectedCashback ? `预计返 ${formatMoney(item.expectedCashback)}` : "预计不返";
  const got = item.actualCashback ? `账单返 ${formatMoney(item.actualCashback)}` : "账单上还没返";
  return ` · ${want} · ${got}`;
}

// 需要用户确认的一笔：系统给出原因推测，最后由用户拍板
export default function ConfirmItem({ item, decision, onDecide }: Props) {
  if (item.result === "match") return null;
  const tag = TAGS[item.result];
  const options = optionsFor(item);

  return (
    <li className="py-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium text-slate-900">{item.merchant}</p>
        <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(item.spend)}</p>
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-2">
        <p className="truncate text-xs text-slate-500">
          {item.date}
          {cashbackLine(item)}
        </p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${tag.style}`}>{tag.text}</span>
      </div>

      <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">{item.note}</p>

      <div className={`mt-2.5 grid gap-2 ${COLS[options.length] ?? "grid-cols-2"}`}>
        {options.map((option) => {
          const selected = decision === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onDecide(option.value)}
              className={`h-10 rounded-full text-[13px] font-medium transition-colors ${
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
