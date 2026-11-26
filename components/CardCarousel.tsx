"use client";

import { useRef } from "react";
import type { WalletCard } from "@/data/mock/wallet";
import CardFace from "./CardFace";

interface Props {
  cards: WalletCard[];
  activeIndex: number;
  onActiveChange: (index: number) => void;
}

// 卡片占轨道宽度的 72%；两头各留 14% 的空白，第一张和最后一张也能停在正中间
const CARD_WIDTH = "w-[72%]";
const EDGE_SPACER = "w-[14%]";

// 仿 Apple 钱包的卡片轮播：左右滑动切换，当前卡放大居中，两侧的卡缩小露出一部分
export default function CardCarousel({ cards, activeIndex, onActiveChange }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);

  function cardElements(): HTMLElement[] {
    return Array.from(trackRef.current?.querySelectorAll<HTMLElement>("[data-card]") ?? []);
  }

  // 滑动时找出离屏幕中线最近的那张卡，作为"当前卡"
  function handleScroll() {
    const track = trackRef.current;
    if (!track) return;
    const center = track.scrollLeft + track.clientWidth / 2;
    let nearest = 0;
    let minDistance = Number.POSITIVE_INFINITY;
    cardElements().forEach((el, index) => {
      const distance = Math.abs(el.offsetLeft + el.offsetWidth / 2 - center);
      if (distance < minDistance) {
        minDistance = distance;
        nearest = index;
      }
    });
    if (nearest !== activeIndex) onActiveChange(nearest);
  }

  // 点旁边露出的卡，也能把它滑到中间
  function scrollTo(index: number) {
    cardElements()
      .at(index)
      ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }

  return (
    <section>
      <div
        ref={trackRef}
        onScroll={handleScroll}
        className="relative -mx-4 flex snap-x snap-mandatory overflow-x-auto pb-6 pt-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        <div className={`${EDGE_SPACER} shrink-0`} aria-hidden />
        {cards.map((card, index) => {
          const active = index === activeIndex;
          return (
            <button
              key={card.id}
              data-card
              type="button"
              onClick={() => scrollTo(index)}
              aria-label={`${card.bank}${card.name}`}
              className={`${CARD_WIDTH} shrink-0 snap-center text-left transition duration-300 ${
                index > 0 ? "-ml-5" : ""
              } ${active ? "z-10 scale-100" : "z-0 scale-[0.86] opacity-60"}`}
            >
              <CardFace card={card} />
            </button>
          );
        })}
        <div className={`${EDGE_SPACER} shrink-0`} aria-hidden />
      </div>
      <div className="-mt-3 flex justify-center gap-1.5">
        {cards.map((card, index) => (
          <span
            key={card.id}
            className={`h-1.5 rounded-full transition-all ${
              index === activeIndex ? "w-4 bg-slate-900" : "w-1.5 bg-slate-300"
            }`}
          />
        ))}
      </div>
    </section>
  );
}
