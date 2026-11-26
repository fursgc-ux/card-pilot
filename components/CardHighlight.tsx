import type { CampaignStatus, WalletCard } from "@/data/mock/wallet";
import { formatMoney } from "@/lib/money";

const STATUS_LABEL: Record<CampaignStatus, string> = {
  active: "进行中",
  not_enrolled: "未报名",
  unused: "未使用",
};

const STATUS_STYLE: Record<CampaignStatus, string> = {
  active: "bg-emerald-100 text-emerald-800",
  not_enrolled: "bg-red-100 text-red-700",
  unused: "bg-slate-200 text-slate-600",
};

interface Props {
  card: WalletCard;
}

// 黄色提示框：随当前选中的卡实时变化
export default function CardHighlight({ card }: Props) {
  const { topCampaign } = card;
  return (
    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-amber-950">
      <div className="flex items-center justify-between text-sm">
        <span>这张卡本月已省</span>
        <span className="text-base font-semibold">{formatMoney(card.savedThisMonth)}</span>
      </div>
      <div className="border-t border-amber-200 pt-2 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-amber-800">本月主打活动</span>
          <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_STYLE[topCampaign.status]}`}>
            {STATUS_LABEL[topCampaign.status]}
          </span>
        </div>
        <p className="mt-1 font-medium">{topCampaign.title}</p>
        <p className="text-amber-800">{topCampaign.detail}</p>
      </div>
    </section>
  );
}
