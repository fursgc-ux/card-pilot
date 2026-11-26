import type { CampaignStatus, WalletCard } from "@/data/mock/wallet";
import { formatMoney } from "@/lib/money";

const STATUS_LABEL: Record<CampaignStatus, string> = {
  active: "进行中",
  not_enrolled: "未报名",
  unused: "未使用",
};

const STATUS_STYLE: Record<CampaignStatus, string> = {
  active: "bg-emerald-50 text-emerald-700",
  not_enrolled: "bg-red-50 text-red-600",
  unused: "bg-slate-100 text-slate-500",
};

interface Props {
  card: WalletCard;
}

// 当前卡信息：随轮播中间那张卡实时变化。三行：卡名 / 本月参与的活动 / 拿到多少返现
export default function CardHighlight({ card }: Props) {
  const { campaign } = card;
  const earned = card.savedThisMonth.amount > 0;

  return (
    <section className="surface divide-y divide-slate-100 px-4">
      <div className="flex items-baseline justify-between gap-2 py-2.5">
        <p className="min-w-0 truncate">
          <span className="text-[15px] font-semibold">{card.name}</span>
          <span className="ml-2 text-xs text-slate-500">{card.bank}</span>
        </p>
        {card.kind === "debit" && (
          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
            储蓄卡 · 示例
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
        <span className="shrink-0 text-slate-500">本月参与活动</span>
        {campaign ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium">{campaign.title}</span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${STATUS_STYLE[campaign.status]}`}>
              {STATUS_LABEL[campaign.status]}
            </span>
          </span>
        ) : (
          <span className="text-slate-400">暂无</span>
        )}
      </div>

      <div className="py-2.5 text-[13px]">
        <div className="flex items-baseline justify-between">
          <span className="text-slate-500">本月返现</span>
          {earned ? (
            <span className="font-semibold text-emerald-600">
              成功获得 <span className="text-base tabular-nums">{formatMoney(card.savedThisMonth)}</span>
            </span>
          ) : (
            <span className="text-base font-semibold tabular-nums text-slate-300">
              {formatMoney(card.savedThisMonth)}
            </span>
          )}
        </div>
        <p
          className={`mt-0.5 text-right text-xs ${
            campaign?.status === "not_enrolled" ? "text-red-500" : "text-slate-400"
          }`}
        >
          {campaign ? campaign.note : "储蓄卡暂不参与推荐，这里只做展示"}
        </p>
      </div>
    </section>
  );
}
