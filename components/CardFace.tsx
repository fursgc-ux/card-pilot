import type { WalletCard } from "@/data/mock/wallet";

interface Props {
  card: WalletCard;
  raised: boolean; // 是否是中间那张：中间的卡阴影更重，看起来浮得更高
}

// 自绘卡面：只有银行名、卡名、卡组织文字和尾号，配色参考真卡，不复制真实卡面和标志
export default function CardFace({ card, raised }: Props) {
  return (
    <div
      className={`relative flex aspect-[1.586] w-full flex-col justify-between overflow-hidden rounded-xl p-3.5 ring-1 ring-black/5 transition-shadow duration-300 ${
        raised
          ? "shadow-[0_14px_28px_-10px_rgba(15,23,42,0.55)]"
          : "shadow-[0_6px_14px_-6px_rgba(15,23,42,0.35)]"
      }`}
      style={{ background: card.face.background, color: card.face.ink }}
    >
      {/* 顶部一层很淡的高光，让卡面有一点光泽 */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/20 via-transparent to-transparent" />
      <div className="relative">
        <p className="text-[10px] tracking-wide opacity-80">{card.bank}</p>
        <p className="mt-0.5 text-[13px] font-semibold leading-tight">{card.name}</p>
      </div>
      <div className="relative flex items-end justify-between">
        <p className="font-mono text-[11px] tracking-[0.18em] opacity-90">•••• {card.last4}</p>
        <p className="text-sm font-bold italic tracking-wide">{card.network}</p>
      </div>
    </div>
  );
}
