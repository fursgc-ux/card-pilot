import TransactionsBoard from "@/components/transactions/TransactionsBoard";
import { initialSelectedCardIds } from "@/data/mock/cards";
import { MOCK_TODAY, progressItems, transactions } from "@/data/mock/transactions";

export default function TransactionsPage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      {/* 和首页、卡包页一样：标题在左，一句话说明在右 */}
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="shrink-0 text-2xl font-bold tracking-tight">交易</h1>
        <p className="truncate text-xs text-slate-500">截至 {MOCK_TODAY}</p>
      </header>
      <TransactionsBoard
        progress={progressItems}
        initialTransactions={transactions}
        myCardIds={initialSelectedCardIds}
        today={MOCK_TODAY}
      />
    </main>
  );
}
