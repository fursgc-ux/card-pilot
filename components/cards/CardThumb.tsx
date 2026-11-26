import type { CardFaceStyle } from "@/data/mock/card-faces";

interface Props {
  face: CardFaceStyle;
  network: string;
}

// 列表里的小卡面：只保留颜色和卡组织文字，和首页轮播里同一张卡配色一致
export default function CardThumb({ face, network }: Props) {
  return (
    <div
      className="flex h-9 w-14 shrink-0 items-end justify-end overflow-hidden rounded-md p-1 shadow-[0_3px_8px_-3px_rgba(15,23,42,0.45)] ring-1 ring-black/5"
      style={{ background: face.background, color: face.ink }}
      aria-hidden
    >
      <span className="text-[8px] font-bold italic leading-none">{network}</span>
    </div>
  );
}
