import ReconcileFlow from "@/components/reconcile/ReconcileFlow";
import { initialSelectedCardIds } from "@/data/mock/cards";
import { mockReport } from "@/data/mock/reconcile";

export default function ReconcilePage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      {/* 和其他页面一样：标题在左，一句话说明在右 */}
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="shrink-0 text-2xl font-bold tracking-tight">核对</h1>
        <p className="truncate text-xs text-slate-500">看看返现有没有到账</p>
      </header>
      <ReconcileFlow report={mockReport} myCardIds={initialSelectedCardIds} />
    </main>
  );
}
