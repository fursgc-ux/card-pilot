import { Suspense } from "react";
import PageHeader from "@/components/PageHeader";
import ReconcileFlow from "@/components/reconcile/ReconcileFlow";
import { initialSelectedCardIds } from "@/data/mock/cards";
import { mockReport } from "@/data/mock/reconcile";

// 核对页：从交易页右上角进入，不在底部导航里。
// 选卡、上传截图后由 /api/reconcile 读截图、逐笔对（M5 第 4 小步）；"用示例账单试试"还是看示例报告（data/mock/reconcile.ts）
// 从提醒点进来带着 ?card=卡 id（M5 第 6 小步）：那张卡直接选好。网址参数在 ReconcileFlow 里读（useSearchParams），
// 外面包一层 Suspense：这个项目开了 Cache Components，页面提前生成时读不到网址参数，先显示占位，到了手机上再换成真的
export default function ReconcilePage() {
  return (
    <main className="flex flex-1 flex-col gap-6">
      <PageHeader title="核对账单" subtitle="看看返现有没有到账" backHref="/transactions" />
      <Suspense fallback={<div className="surface px-4 py-5 text-center text-sm text-slate-400">正在打开…</div>}>
        <ReconcileFlow sample={mockReport} myCardIds={initialSelectedCardIds} />
      </Suspense>
    </main>
  );
}
