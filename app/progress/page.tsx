import ProgressBoard from "@/components/progress/ProgressBoard";
import { MOCK_TODAY, progressItems, transactions } from "@/data/mock/progress";

export default function ProgressPage() {
  return (
    <main className="flex flex-1 flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold">活动进度</h1>
        <p className="text-sm text-slate-500">截至 {MOCK_TODAY}，看看每个活动还能返多少</p>
      </header>
      <ProgressBoard progress={progressItems} initialTransactions={transactions} today={MOCK_TODAY} />
    </main>
  );
}
