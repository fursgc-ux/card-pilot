import AutomationStatus from "@/components/cards/AutomationStatus";
import CardWallet from "@/components/cards/CardWallet";
import PageHeader from "@/components/PageHeader";
import { automationStatus, initialEnrolledCampaignIds, initialSelectedCardIds } from "@/data/mock/cards";
import { campaignsForCard } from "@/lib/card-library";
import { toCampaignView } from "@/lib/campaign-text";
import { campaigns, cards, toCardView } from "@/lib/cards";
import { cachedToday } from "@/lib/today";

export default async function CardsPage() {
  // 每张卡今天能参加的全部活动：卡活动、银行活动、渠道活动按卡拼好，过期的已去掉
  const today = await cachedToday();
  const campaignsByCard = Object.fromEntries(
    cards.map((card) => [
      card.id,
      campaignsForCard(card, campaigns, today).map(({ campaign, level }) => toCampaignView(campaign, level)),
    ]),
  );

  return (
    <main className="flex flex-1 flex-col gap-6">
      <PageHeader title="我的卡包" subtitle="只需卡片名称，不需要卡号" />
      <CardWallet
        library={cards.map(toCardView)}
        campaignsByCard={campaignsByCard}
        initialSelectedIds={initialSelectedCardIds}
        initialEnrolledIds={initialEnrolledCampaignIds}
      />
      <AutomationStatus applePay={automationStatus.applePay} sms={automationStatus.sms} />
    </main>
  );
}
