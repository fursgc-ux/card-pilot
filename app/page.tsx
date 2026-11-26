import Assistant from "@/components/Assistant";
import WalletSection from "@/components/WalletSection";
import { examplePrompts, overview } from "@/data/mock/home";
import { defaultActiveCardId, walletCards } from "@/data/mock/wallet";
import PageHeader from "@/components/PageHeader";

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      <PageHeader title="Card Pilot" subtitle="帮你做出最优惠的支付选择" />
      <WalletSection
        cards={walletCards}
        defaultActiveCardId={defaultActiveCardId}
        expectedCashback={overview.expectedCashback}
      />
      <Assistant examplePrompts={examplePrompts} />
    </main>
  );
}
