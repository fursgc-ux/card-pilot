import type { Campaign } from "@/lib/types";
import EnrollSwitch from "./EnrollSwitch";

interface Props {
  campaign: Campaign;
  enrolled: boolean;
  onToggle: () => void;
}

// 一条活动：左边是活动内容和来源，右边是报名开关
export default function CampaignRow({ campaign, enrolled, onToggle }: Props) {
  return (
    <li className="flex items-start justify-between gap-3 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">{campaign.title}</p>
        <p className="mt-0.5 text-xs text-slate-500">{campaign.summary}</p>
        {/* 数据可追溯：每条活动都标明截止日期、来源类型和最近核实日期 */}
        <p className="mt-1 text-[11px] text-slate-400">
          截止 {campaign.endDate} · {campaign.sourceType} · 核实于 {campaign.verifiedAt}
        </p>
      </div>
      {campaign.needEnroll ? (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <EnrollSwitch on={enrolled} onToggle={onToggle} />
          <span className={`text-[11px] ${enrolled ? "text-emerald-600" : "text-red-500"}`}>
            {enrolled ? "已报名" : "未报名"}
          </span>
        </div>
      ) : (
        <span className="shrink-0 pt-1 text-xs text-slate-400">无需报名</span>
      )}
    </li>
  );
}
