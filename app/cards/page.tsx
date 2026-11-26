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
    <main className="flex flex-1 flex-col gap-6">
      <header>
        <h1 className="text-xl font-semibold">我的卡包</h1>
        <p className="text-sm text-slate-500">只需选择卡片名称，不需要卡号</p>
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
