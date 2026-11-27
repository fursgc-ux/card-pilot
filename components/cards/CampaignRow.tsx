import type { CampaignView } from "@/lib/campaign-text";
import EnrollSwitch from "./EnrollSwitch";

interface Props {
  campaign: CampaignView;
  enrolled: boolean;
  onToggle: () => void;
}

// 活动从哪一层来：卡自己的、银行的、卡组织或 Apple Pay 的
const LEVEL_LABEL: Record<CampaignView["level"], string> = {
  卡: "卡活动",
  银行: "银行活动",
  渠道: "渠道活动",
};

// 一条活动：左边是活动内容和来源，右边是报名开关
export default function CampaignRow({ campaign, enrolled, onToggle }: Props) {
  return (
    <li className="flex items-start justify-between gap-3 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-900">
          <span className="mr-1.5 inline-block rounded bg-slate-100 px-1.5 py-px align-[1px] text-[11px] font-normal text-slate-500">
            {LEVEL_LABEL[campaign.level]}
          </span>
          {campaign.title}
        </p>
        <p className="mt-0.5 text-xs text-slate-500">{campaign.summary}</p>
        {/* 数据可追溯：每条活动都标明截止日期、来源类型和最近核实日期（日期省掉年份，一行放得下） */}
        <p className="mt-1 text-[11px] text-slate-400">
          截止 {campaign.endDate.slice(5)} · {campaign.sourceType}来源 · {campaign.verifiedAt.slice(5)} 核实
        </p>
      </div>
      {campaign.needEnroll === "需要" ? (
        <div className="flex shrink-0 flex-col items-end gap-1">
          <EnrollSwitch on={enrolled} onToggle={onToggle} />
          <span className={`text-[11px] ${enrolled ? "text-emerald-600" : "text-red-500"}`}>
            {enrolled ? "已报名" : "未报名"}
          </span>
        </div>
      ) : (
        <span className="shrink-0 pt-1 text-xs text-slate-400">
          {campaign.needEnroll === "不需要" ? "无需报名" : "报名待确认"}
        </span>
      )}
    </li>
  );
}
