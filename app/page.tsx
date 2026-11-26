import Assistant from "@/components/Assistant";
import WalletSection from "@/components/WalletSection";
import { examplePrompts, overview } from "@/data/mock/home";
import { defaultActiveCardId, walletCards } from "@/data/mock/wallet";

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-4">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">Card Pilot</h1>
        <p className="text-sm text-slate-500">帮你做出合适的支付选择</p>
      </header>
      <WalletSection
        cards={walletCards}
        defaultActiveCardId={defaultActiveCardId}
        expectedCashback={overview.expectedCashback}
      />
      <Assistant examplePrompts={examplePrompts} />
    </main>
  );
}
