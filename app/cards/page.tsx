import AutomationStatus from "@/components/cards/AutomationStatus";
import CardWallet from "@/components/cards/CardWallet";
import PageHeader from "@/components/PageHeader";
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
      <PageHeader title="我的卡包" subtitle="只需卡片名称，不需要卡号" />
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
