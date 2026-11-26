"use client";

import { useState } from "react";
import type { Campaign, CardProduct } from "@/lib/types";
import CampaignRow from "./CampaignRow";

interface Props {
  card: CardProduct;
  campaigns: Campaign[];
  enrolledIds: Set<string>;
  onToggleEnroll: (campaignId: string) => void;
  onRemove: () => void;
}

export default function CardItem({ card, campaigns, enrolledIds, onToggleEnroll, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  const pending = campaigns.filter((c) => c.needEnroll && !enrolledIds.has(c.id)).length;

  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-start justify-between gap-3 text-left"
      >
        <div>
          <p className="font-semibold text-slate-900">{card.name}</p>
          <p className="text-xs text-slate-500">
            {card.network} · {card.currencyType} · {campaigns.length} 个活动
          </p>
        </div>
        {pending > 0 && (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">
            {pending} 个待报名
          </span>
        )}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <ul className="space-y-3">
            {campaigns.map((campaign) => (
              <CampaignRow
                key={campaign.id}
                campaign={campaign}
                enrolled={enrolledIds.has(campaign.id)}
                onToggle={() => onToggleEnroll(campaign.id)}
              />
            ))}
          </ul>
          <button type="button" onClick={onRemove} className="text-xs text-slate-400 underline">
            从我的卡包移除
          </button>
        </div>
      )}
    </li>
  );
}
