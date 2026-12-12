import { faceOf } from "@/data/mock/card-faces";
import { cardById } from "@/lib/cards";
import { formatMoney } from "@/lib/money";
import { allDecided, needsConfirm, summarize } from "@/lib/reconcile";
import type { ReconcileDecision, ReconcileReport } from "@/lib/types";
import CardThumb from "../cards/CardThumb";
import ConfirmItem from "./ConfirmItem";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  report: ReconcileReport;
  decisions: Record<string, ReconcileDecision>;
  onDecide: (itemId: string, decision: ReconcileDecision) => void;
  onConfirm: () => void;
  onRestart: () => void;
  saving?: boolean; // 正在把确认结果写进记录
  error?: string | null; // 没写成的原因
}

// 第三步：核对报告。一致的自动通过，对不上的列在最前面让用户确认
export default function ReportStep({ report, decisions, onDecide, onConfirm, onRestart, saving, error }: Props) {
  const card = cardById(report.cardId);
  const summary = summarize(report);
  const toConfirm = report.items.filter(needsConfirm);
  const matched = report.items.filter((item) => !needsConfirm(item));
  const ready = allDecided(report, decisions);

  return (
    <>
      <section className="surface p-4">
        <div className="flex items-center gap-3">
          <CardThumb face={faceOf(report.cardId)} network={card?.network ?? ""} />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">{card?.name}</p>
            <p className="text-xs text-slate-500">
              {report.period ? `${report.period} · ` : ""}共 {summary.total} 笔
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 divide-x divide-slate-100 border-t border-slate-100 pt-3">
          <div className="pr-3">
            <p className="text-[11px] text-slate-500">预计返现</p>
            <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">{formatMoney(summary.expected)}</p>
          </div>
          <div className="pl-4">
            <p className="text-[11px] text-slate-500">账单实际到账</p>
            <p className="mt-0.5 text-xl font-semibold tracking-tight tabular-nums">{formatMoney(summary.actual)}</p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          <span className="text-emerald-600">{summary.matched} 笔一致</span>
          {summary.toConfirm > 0 && <span className="text-red-500"> · {summary.toConfirm} 笔需要你确认</span>}
        </p>
      </section>

      {toConfirm.length > 0 && (
        <section>
          <SectionTitle title="需要你确认" count={toConfirm.length} />
          <ul className="surface divide-y divide-slate-100 px-4">
            {toConfirm.map((item) => (
              <ConfirmItem
                key={item.id}
                item={item}
                decision={decisions[item.id]}
                onDecide={(decision) => onDecide(item.id, decision)}
              />
            ))}
          </ul>
        </section>
      )}

      {matched.length > 0 && (
      <section>
        <SectionTitle title="一致" count={matched.length} />
        <ul className="surface divide-y divide-slate-100 px-4">
          {matched.map((item) => (
            <li key={item.id} className="py-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-sm font-medium text-slate-900">{item.merchant}</p>
                <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(item.spend)}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2 text-xs">
                <p className="truncate text-slate-500">
                  {item.date}
                  {item.note && ` · ${item.note}`}
                </p>
                {item.actualCashback ? (
                  <p className="shrink-0 text-emerald-600">返 {formatMoney(item.actualCashback)} ✓</p>
                ) : (
                  <p className="shrink-0 text-slate-400">✓</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
      )}

      {report.extras && report.extras.length > 0 && (
        <section>
          <SectionTitle title="另外" />
          <ul className="surface divide-y divide-slate-100 px-4">
            {report.extras.map((line) => (
              <li key={line} className="py-3.5 text-xs leading-relaxed text-slate-500">
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="space-y-2">
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-center text-xs text-red-600">{error}</p>}
        <button
          type="button"
          onClick={onConfirm}
          disabled={!ready || saving}
          className="h-11 w-full rounded-full bg-slate-900 text-sm font-medium text-white disabled:bg-slate-300"
        >
          {saving ? "正在改记录…" : ready ? "确认核对结果" : "先选好上面每一笔的情况"}
        </button>
        <button type="button" onClick={onRestart} className="w-full py-1 text-xs text-slate-500">
          识别有误？重新上传
        </button>
      </div>
    </>
  );
}
