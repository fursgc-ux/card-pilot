import type { Campaign } from "@/lib/types";

interface Props {
  campaign: Campaign;
  enrolled: boolean;
  onToggle: () => void;
}

export default function CampaignRow({ campaign, enrolled, onToggle }: Props) {
  return (
    <li className="space-y-1 border-t border-slate-100 pt-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-slate-800">{campaign.title}</p>
          <p className="text-xs text-slate-500">{campaign.summary}</p>
        </div>
        {campaign.needEnroll ? (
          <button
            type="button"
            onClick={onToggle}
            aria-pressed={enrolled}
            className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium ${
              enrolled ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
            }`}
          >
            {enrolled ? "已报名" : "未报名"}
          </button>
        ) : (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600">
            无需报名
          </span>
        )}
      </div>
      <p className="text-xs text-slate-400">
        有效期 {campaign.startDate} 至 {campaign.endDate} · 来源：{campaign.sourceType} · 核实于{" "}
        {campaign.verifiedAt}
      </p>
    </li>
  );
}
