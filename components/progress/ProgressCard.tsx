import Link from "next/link";
import { daysBetween } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { CampaignProgress } from "@/lib/types";

interface Props {
  item: CampaignProgress;
  today: string;
}

// 距离结束 7 天以内，标记为"即将到期"
const EXPIRING_DAYS = 7;

export default function ProgressCard({ item, today }: Props) {
  const daysLeft = daysBetween(today, item.endDate);
  const { cap } = item;
  const capped = cap !== undefined && item.earned.amount >= cap.amount;
  const percent = cap ? Math.min(100, Math.round((item.earned.amount / cap.amount) * 100)) : 0;
  const unused = item.spent.amount === 0;

  const status = !item.enrolled ? "未报名" : capped ? "已封顶" : unused ? "未使用" : "进行中";
  const statusStyle = !item.enrolled
    ? "bg-amber-100 text-amber-800"
    : capped || unused
      ? "bg-slate-200 text-slate-700"
      : "bg-emerald-100 text-emerald-800";

  return (
    <li className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-slate-900">{item.campaignTitle}</p>
          <p className="text-xs text-slate-500">{item.cardName}</p>
        </div>
        <div className="flex shrink-0 gap-1">
          {daysLeft <= EXPIRING_DAYS && (
            <span className="whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">
              即将到期
            </span>
          )}
          <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs ${statusStyle}`}>
            {status}
          </span>
        </div>
      </div>

      <div>
        <div className="mb-1 flex justify-between text-xs text-slate-600">
          <span>已返 {formatMoney(item.earned)}</span>
          <span>{cap ? `上限 ${formatMoney(cap)}` : "不设上限"}</span>
        </div>
        {cap && (
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>

      <p className="text-xs text-slate-500">
        本期已刷 {formatMoney(item.spent)} · {item.endDate} 结束，还剩 {daysLeft} 天
      </p>

      {!item.enrolled && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          还没报名：本期已刷的 {formatMoney(item.spent)} 拿不到这个活动的返现，报名前的消费通常也不能补录。
          <Link href="/cards" className="ml-1 underline">
            去卡包报名
          </Link>
        </p>
      )}
    </li>
  );
}
