import Assistant from "@/components/Assistant";
import WalletSection from "@/components/WalletSection";
import { examplePrompts, overview } from "@/data/mock/home";
import { defaultActiveCardId, walletCards } from "@/data/mock/wallet";

export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-3">
      {/* 标题和一句话说明放同一行，省出一行空间 */}
      <header className="flex items-baseline justify-between gap-3">
        <h1 className="shrink-0 text-2xl font-bold tracking-tight">Card Pilot</h1>
        <p className="truncate text-xs text-slate-500">帮你做出最优惠的支付选择</p>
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
