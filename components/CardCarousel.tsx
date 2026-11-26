"use client";

import { useRef } from "react";
import type { WalletCard } from "@/data/mock/wallet";
import CardFace from "./CardFace";

interface Props {
  cards: WalletCard[];
  activeIndex: number;
  onActiveChange: (index: number) => void;
}

// 手指横向滑动超过这么多像素才算换卡，避免轻点一下被当成滑动
const SWIPE_THRESHOLD = 30;
// 两侧的卡缩小到 80%，并向外移动自身宽度的 42%，露出一截在中间那张卡后面
const SIDE_SCALE = 0.8;
const SIDE_SHIFT_PERCENT = 42;

// 每张卡相对"正中间"的位置：0 = 中间，-1 = 左边，1 = 右边。
// 首尾相接，所以一直往一个方向滑也能转回来。
function positionOf(index: number, activeIndex: number, total: number): number {
  let position = index - activeIndex;
  if (position > total / 2) position -= total;
  if (position < -total / 2) position += total;
  return position;
}

// 叠放式卡片轮播：中间一张最大，左右两张缩小、藏在它后面露出一截
export default function CardCarousel({ cards, activeIndex, onActiveChange }: Props) {
  const startX = useRef<number | null>(null);
  const justSwiped = useRef(false);
  const total = cards.length;

  function move(step: number) {
    onActiveChange((activeIndex + step + total) % total);
  }

  return (
    <section>
      <div
        className="relative touch-pan-y select-none"
        onPointerDown={(event) => {
          startX.current = event.clientX;
          justSwiped.current = false;
        }}
        onPointerUp={(event) => {
          if (startX.current === null) return;
          const distance = event.clientX - startX.current;
          startX.current = null;
          if (Math.abs(distance) < SWIPE_THRESHOLD) return;
          justSwiped.current = true; // 这次是滑动，不要再当成点击
          move(distance < 0 ? 1 : -1);
        }}
        onPointerCancel={() => {
          startX.current = null;
        }}
      >
        {/* 看不见的占位块，用来撑出中间那张卡的高度 */}
        <div className="invisible mx-auto aspect-[1.586] w-[64%]" aria-hidden />

        {cards.map((card, index) => {
          const position = positionOf(index, activeIndex, total);
          const isCenter = position === 0;
          const visible = Math.abs(position) <= 1;
          return (
            <button
              key={card.id}
              type="button"
              tabIndex={visible ? 0 : -1}
              aria-label={`${card.bank}${card.name}`}
              aria-current={isCenter}
              onClick={() => {
                if (!justSwiped.current) onActiveChange(index);
              }}
              className="absolute left-1/2 top-0 w-[64%] text-left transition-[transform,opacity] duration-300 ease-out"
              style={{
                transform: `translateX(${-50 + position * SIDE_SHIFT_PERCENT}%) scale(${
                  isCenter ? 1 : SIDE_SCALE
                })`,
                zIndex: isCenter ? 20 : 10,
                opacity: visible ? 1 : 0,
                pointerEvents: visible ? "auto" : "none",
              }}
            >
              <CardFace card={card} raised={isCenter} />
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex justify-center gap-1.5">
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
