"use client";

import { useState } from "react";
import type { WalletCard } from "@/data/mock/wallet";
import type { Money } from "@/lib/money";
import CardCarousel from "./CardCarousel";
import CardHighlight from "./CardHighlight";
import OverviewCard from "./OverviewCard";

interface Props {
  cards: WalletCard[];
  defaultActiveCardId: string;
  expectedCashback: Money;
}

// 本月总览、卡片轮播、当前卡信息放在一起，因为后两个共用"当前选中哪张卡"这个状态
export default function WalletSection({ cards, defaultActiveCardId, expectedCashback }: Props) {
  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(
      0,
      cards.findIndex((card) => card.id === defaultActiveCardId),
    ),
  );

  // 本月总共省下的钱 = 每张卡本月已省之和（Mock 阶段都按人民币计）
  const totalSaved: Money = {
    amount: cards.reduce((sum, card) => sum + card.savedThisMonth.amount, 0),
    currency: "CNY",
  };

  const activeCard = cards[activeIndex] ?? cards[0];

  return (
    <div className="space-y-3">
      <OverviewCard saved={totalSaved} expectedCashback={expectedCashback} />
      <CardCarousel cards={cards} activeIndex={activeIndex} onActiveChange={setActiveIndex} />
      {activeCard && <CardHighlight card={activeCard} />}
    </div>
  );
}
