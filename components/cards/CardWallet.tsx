"use client";

import { useState } from "react";
import type { Campaign, CardProduct } from "@/lib/types";
import CardItem from "./CardItem";

interface Props {
  library: CardProduct[];
  campaigns: Campaign[];
  initialSelectedIds: string[];
  initialEnrolledIds: string[];
}

// Mock 阶段：选择只存在页面内存里，刷新会恢复成示例数据；接数据库后才会真正保存
export default function CardWallet({ library, campaigns, initialSelectedIds, initialEnrolledIds }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSelectedIds);
  const [enrolledIds, setEnrolledIds] = useState<Set<string>>(new Set(initialEnrolledIds));

  const myCards = library.filter((card) => selectedIds.includes(card.id));
  const otherCards = library.filter((card) => !selectedIds.includes(card.id));
  const campaignsOf = (cardId: string) => campaigns.filter((c) => c.cardId === cardId);

  function toggleEnroll(campaignId: string) {
    setEnrolledIds((prev) => {
      const next = new Set(prev);
      if (next.has(campaignId)) next.delete(campaignId);
      else next.add(campaignId);
      return next;
    });
  }

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-700">我的卡（{myCards.length}）</h2>
        {myCards.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">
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

      <section className="space-y-2">
        <h2 className="text-sm font-medium text-slate-700">添加卡片</h2>
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {otherCards.map((card) => (
            <li key={card.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm text-slate-800">{card.name}</p>
                <p className="text-xs text-slate-500">
                  {card.network} · {card.currencyType}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedIds((prev) => [...prev, card.id])}
                className="shrink-0 rounded-full border border-slate-300 px-3 py-1 text-xs text-slate-700"
              >
                添加
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
