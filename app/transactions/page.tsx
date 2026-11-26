import Link from "next/link";
import PageHeader from "@/components/PageHeader";
import TransactionsBoard from "@/components/transactions/TransactionsBoard";
import { initialSelectedCardIds } from "@/data/mock/cards";
import { MOCK_TODAY, progressItems, transactions } from "@/data/mock/transactions";

export default function TransactionsPage() {
  return (
    <main className="flex flex-1 flex-col gap-6">
      <PageHeader
        title="交易"
        action={
          // 核对是低频功能，不占底部导航，入口放这里；用蓝色和页面里的黑白按钮区分开
          <Link
            href="/transactions/reconcile"
            className="flex h-10 items-center gap-2 rounded-full bg-blue-600 px-4 text-sm font-medium text-white shadow-[0_6px_16px_-6px_rgba(37,99,235,0.7)] active:bg-blue-700"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-[18px] w-[18px]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" />
              <path d="m9 11 2 2 4-4" />
            </svg>
            核对账单
          </Link>
        }
      />
      <TransactionsBoard
        progress={progressItems}
        initialTransactions={transactions}
        myCardIds={initialSelectedCardIds}
        today={MOCK_TODAY}
      />
    </main>
  );
}
