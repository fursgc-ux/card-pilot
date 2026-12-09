import PageHeader from "@/components/PageHeader";
import ReconcileFlow from "@/components/reconcile/ReconcileFlow";
import { initialSelectedCardIds } from "@/data/mock/cards";
import { mockReport } from "@/data/mock/reconcile";

// 核对页：从交易页右上角进入，不在底部导航里。
// 选卡、上传截图后由 /api/reconcile 读截图、逐笔对（M5 第 4 小步）；"用示例账单试试"还是看示例报告（data/mock/reconcile.ts）
export default function ReconcilePage() {
  return (
    <main className="flex flex-1 flex-col gap-6">
      <PageHeader title="核对账单" subtitle="看看返现有没有到账" backHref="/transactions" />
      <ReconcileFlow sample={mockReport} myCardIds={initialSelectedCardIds} />
    </main>
  );
}
