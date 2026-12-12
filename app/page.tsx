import ChatAssistant from "@/components/ChatAssistant";
import HomeReminder from "@/components/HomeReminder";
import PageHeader from "@/components/PageHeader";
import WalletSection from "@/components/WalletSection";
import { examplePrompts, frequentMerchants, overview } from "@/data/mock/home";
import { defaultActiveCardId, walletCards } from "@/data/mock/wallet";

// 首页：卡包 + 对话式助手（接 /api/chat 的主 Agent）。
// M3 第 6 步重构：对话版评测追平旧版后（2026-12-05），换掉了原来的一问一答助手（/api/ask + /api/agent）
export default function HomePage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      <PageHeader title="Card Pilot" subtitle="帮你做出最优惠的支付选择" />
      <WalletSection
        cards={walletCards}
        defaultActiveCardId={defaultActiveCardId}
        expectedCashback={overview.expectedCashback}
      />
      {/* 该核对账单的提醒，有才显示（M5 第 6 小步） */}
      <HomeReminder />
      <ChatAssistant
        examplePrompts={examplePrompts}
        frequentMerchants={frequentMerchants}
      />
    </main>
  );
}
