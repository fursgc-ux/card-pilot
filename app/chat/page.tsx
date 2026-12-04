import ChatAssistant from "@/components/ChatAssistant";
import PageHeader from "@/components/PageHeader";
import WalletSection from "@/components/WalletSection";
import { examplePrompts, frequentMerchants, overview } from "@/data/mock/home";
import { defaultActiveCardId, walletCards } from "@/data/mock/wallet";

// 对话式首页的试用版（M3 第 6 步重构第 4 小步）：和首页一样的布局，助手换成接 /api/chat 的主 Agent。
// 评测追平旧路径后，首页换成这个，旧的 /api/ask、/api/agent 删掉
export default function ChatPage() {
  return (
    <main className="flex flex-1 flex-col gap-5">
      <PageHeader title="Card Pilot" subtitle="对话版（试用）" />
      <WalletSection
        cards={walletCards}
        defaultActiveCardId={defaultActiveCardId}
        expectedCashback={overview.expectedCashback}
      />
      <ChatAssistant
        examplePrompts={examplePrompts}
        frequentMerchants={frequentMerchants}
      />
    </main>
  );
}
