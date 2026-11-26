import type { WalletCard } from "@/data/mock/wallet";

interface Props {
  card: WalletCard;
}

// 自绘卡面：只有银行名、卡名、卡组织文字和尾号，不复制真实卡面
export default function CardFace({ card }: Props) {
  return (
    <div
      className={`relative flex aspect-[1.586] w-full flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${card.gradient} p-4 text-white shadow-lg`}
    >
      <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10" />
      <div>
        <p className="text-xs text-white/80">{card.bank}</p>
        <p className="mt-0.5 text-base font-semibold">{card.name}</p>
      </div>
      <div className="flex items-end justify-between">
        <p className="font-mono text-sm tracking-widest text-white/90">•••• {card.last4}</p>
        <p className="text-lg font-bold italic tracking-wide">{card.network}</p>
      </div>
    </div>
  );
}
