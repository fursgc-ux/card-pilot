import { cardById } from "@/data/mock/cards";
import { daysBetween } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { CampaignProgress } from "@/lib/types";

interface Props {
  item: CampaignProgress; // 只会传进来已报名的活动
  today: string;
}

// 距离结束 7 天以内，标记为"即将到期"
const EXPIRING_DAYS = 7;

// 一个已报名活动的进度小卡片：已返多少、离上限多远、还剩几天
export default function ProgressCard({ item, today }: Props) {
  const daysLeft = daysBetween(today, item.endDate);
  const { cap } = item;
  const capped = cap !== undefined && item.earned.amount >= cap.amount;
  const percent = cap ? Math.min(100, Math.round((item.earned.amount / cap.amount) * 100)) : 0;
  const unused = item.spent.amount === 0;

  const status = capped ? "已封顶" : unused ? "未使用" : "进行中";
  const statusStyle = capped || unused ? "bg-slate-100 text-slate-500" : "bg-emerald-50 text-emerald-700";

  return (
    <li className="surface flex w-[264px] shrink-0 snap-start flex-col p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-slate-900">{item.campaignTitle}</p>
          <p className="truncate text-xs text-slate-500">{cardById(item.cardId)?.name}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${statusStyle}`}>{status}</span>
      </div>

      <div className="mt-3 flex items-baseline justify-between">
        <span className="text-xl font-semibold tracking-tight tabular-nums">
          {formatMoney(item.earned)}
        </span>
        <span className="text-xs text-slate-400">{cap ? `上限 ${formatMoney(cap)}` : "不设上限"}</span>
      </div>
      {/* 没有上限的活动不画进度条，但留出同样的高度，几张卡片才能对齐 */}
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
        {cap && <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />}
      </div>

      <p className="mt-2 text-[11px] text-slate-500">
        已刷 {formatMoney(item.spent)} · 还剩 {daysLeft} 天
        {daysLeft <= EXPIRING_DAYS && <span className="text-red-500"> · 即将到期</span>}
      </p>
    </li>
  );
}
