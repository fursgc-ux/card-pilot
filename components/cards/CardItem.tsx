"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import type { CampaignView } from "@/lib/campaign-text";
import type { CardView } from "@/lib/cards";
import CampaignRow from "./CampaignRow";
import CardThumb from "./CardThumb";

interface Props {
  card: CardView;
  campaigns: CampaignView[];
  enrolledIds: Set<string>;
  onToggleEnroll: (campaignId: string) => void;
  onRemove: () => void;
}

// 我的卡里的一张卡：点开能看到这张卡的活动，并标记是否已报名
export default function CardItem({ card, campaigns, enrolledIds, onToggleEnroll, onRemove }: Props) {
  const [open, setOpen] = useState(false);
  const pending = campaigns.filter((c) => c.needEnroll === "需要" && !enrolledIds.has(c.id)).length;

  return (
    <li className="surface">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
      >
        <CardThumb face={faceOf(card.id)} network={card.network} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-slate-900">{card.name}</p>
          {/* 第二行：左边是卡组织和币种，右边是活动状态。状态放这一行，卡名就不会被挤掉 */}
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <p className="truncate text-xs text-slate-500">
              {card.network} · {card.billing}
            </p>
            {pending > 0 ? (
              <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11px] text-red-600">
                {pending} 个待报名
              </span>
            ) : (
              campaigns.length > 0 && (
                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
                  {campaigns.length} 个活动
                </span>
              )
            )}
          </div>
        </div>
        <svg
          viewBox="0 0 24 24"
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? "rotate-90" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>

      {open && (
        <div className="mx-4 border-t border-slate-100">
          {campaigns.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {campaigns.map((campaign) => (
                <CampaignRow
                  key={campaign.id}
                  campaign={campaign}
                  enrolled={enrolledIds.has(campaign.id)}
                  onToggle={() => onToggleEnroll(campaign.id)}
                />
              ))}
            </ul>
          ) : (
            <p className="py-3 text-sm text-slate-400">暂时还没有收录这张卡的活动</p>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-slate-100 py-2.5">
            <p className="text-[11px] text-slate-400">
              {campaigns.some((c) => c.sourceType === "社区") && "社区来源的活动来自公开报道，仅供参考"}
            </p>
            <button type="button" onClick={onRemove} className="shrink-0 text-xs text-slate-400">
              从卡包移除
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
