"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import type { CampaignView } from "@/lib/campaign-text";
import type { CardView } from "@/lib/cards";
import CardItem from "./CardItem";
import CardThumb from "./CardThumb";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  library: CardView[];
  campaignsByCard: Record<string, CampaignView[]>; // 每张卡今天能参加的全部活动（三层已拼好）
  initialSelectedIds: string[];
  initialEnrolledIds: string[];
}

// Mock 阶段：选择只存在页面内存里，刷新会恢复成示例数据；接数据库后才会真正保存
export default function CardWallet({ library, campaignsByCard, initialSelectedIds, initialEnrolledIds }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set(initialEnrolledIds));

  // 我的卡按添加顺序排列（和首页轮播一致），新加的卡排在最后
  const myCards = selectedIds
    .map((id) => library.find((card) => card.id === id))
    .filter((card): card is CardView => card !== undefined);
  const otherCards = library.filter((card) => !selectedIds.includes(card.id));
  const campaignsOf = (cardId: string) => campaignsByCard[cardId] ?? [];

  function toggleEnroll(campaignId: string) {
    setEnrolledIds((prev) => {
      const next = new Set(prev);
      if (next.has(campaignId)) next.delete(campaignId);
      else next.add(campaignId);
      return next;
    });
  }

  return (
    <>
      <section>
        <SectionTitle title="我的卡" count={myCards.length} />
        {myCards.length === 0 ? (
          <p className="surface px-4 py-6 text-center text-sm text-slate-500">
            还没有添加卡片，从下面选择你手上的卡
          </p>
        ) : (
          <ul className="space-y-3">
            {myCards.map((card) => (
              <CardItem
                key={card.id}
                card={card}
                campaigns={campaignsOf(card.id)}
                enrolledIds={enrolledIds}
                onToggleEnroll={toggleEnroll}
                onRemove={() => setSelectedIds((prev) => prev.filter((id) => id !== card.id))}
              />
            ))}
          </ul>
        )}
      </section>

      {otherCards.length > 0 && (
        <section>
          <SectionTitle title="添加卡片" />
          <ul className="surface divide-y divide-slate-100 px-4">
            {otherCards.map((card) => (
              <li key={card.id} className="flex items-center gap-3 py-3.5">
                <CardThumb face={faceOf(card.id)} network={card.network} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-900">{card.name}</p>
                  <p className="text-xs text-slate-500">
                    {card.network} · {card.billing}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIds((prev) => [...prev, card.id])}
                  className="shrink-0 rounded-full bg-slate-100 px-3.5 py-1.5 text-xs font-medium text-slate-900 active:bg-slate-200"
                >
                  添加
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
