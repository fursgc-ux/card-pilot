import AutomationStatus from "@/components/cards/AutomationStatus";
import CardWallet from "@/components/cards/CardWallet";
import {
  automationStatus,
  campaigns,
  cardLibrary,
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "@/data/mock/cards";

export default function CardsPage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      {/* 和首页一样：标题在左，一句话说明在右 */}
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="shrink-0 text-2xl font-bold tracking-tight">我的卡包</h1>
        <p className="truncate text-xs text-slate-500">只需卡片名称，不需要卡号</p>
      </header>
      <CardWallet
        library={cardLibrary}
        campaigns={campaigns}
        initialSelectedIds={initialSelectedCardIds}
        initialEnrolledIds={initialEnrolledCampaignIds}
      />
      <AutomationStatus applePay={automationStatus.applePay} sms={automationStatus.sms} />
    </main>
  );
}
