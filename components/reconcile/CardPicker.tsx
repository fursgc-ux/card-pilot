import { faceOf } from "@/data/mock/card-faces";
import { cardById } from "@/lib/cards";
import CardThumb from "../cards/CardThumb";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  cardIds: string[]; // 卡包里的卡
  picked: string | null;
  onPick: (cardId: string) => void;
}

// 这是哪张卡的账单：上传前先选（项目主人定，2026-12-09）。
// 不让模型从截图里猜：截图上一般只有银行名和尾号，同一家银行有两张卡时猜不准，选错了整份报告都会对不上
export default function CardPicker({ cardIds, picked, onPick }: Props) {
  return (
    <section>
      <SectionTitle title="这是哪张卡的账单" />
      <ul className="surface divide-y divide-slate-100 px-4">
        {cardIds.map((id) => {
          const card = cardById(id);
          if (!card) return null;
          const active = id === picked;
          return (
            <li key={id}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onPick(id)}
                className="flex w-full items-center gap-3 py-3.5 text-left"
              >
                <CardThumb face={faceOf(id)} network={card.network} />
                <span className="min-w-0 flex-1 truncate text-sm text-slate-900">{card.name}</span>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                    active ? "bg-slate-900 text-white" : "bg-slate-100"
                  }`}
                  aria-hidden
                >
                  {active && (
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
