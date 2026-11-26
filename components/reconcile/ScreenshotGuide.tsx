"use client";

import Link from "next/link";
import { useState } from "react";
import { commonLastStep, guideForBank } from "@/data/bank-guides";
import { cardById } from "@/data/mock/cards";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  // 用户卡包里的卡，按卡包里的顺序。切换按钮完全由它决定：卡包加了卡，这里就多一家银行。
  // Mock 阶段读的是示例数据；接入数据库后，卡包页一改，这里实时跟着变。
  cardIds: string[];
  defaultCardId: string;
}

// 去哪里截图：按银行切换，告诉用户在对应银行 App 里怎么找到交易明细
export default function ScreenshotGuide({ cardIds, defaultCardId }: Props) {
  // 卡包里的卡按银行去重：同一家银行的两张卡只显示一个按钮
  const banks: { bank: string; short: string }[] = [];
  for (const id of cardIds) {
    const card = cardById(id);
    if (card && !banks.some((b) => b.bank === card.bank)) banks.push({ bank: card.bank, short: card.short });
  }

  const [picked, setPicked] = useState(() => cardById(defaultCardId)?.bank ?? "");
  // 选中的银行如果已经不在卡包里了，就退回第一家
  const activeBank = banks.some((b) => b.bank === picked) ? picked : banks[0]?.bank;

  if (!activeBank) {
    return (
      <Link href="/cards" className="surface block px-4 py-5 text-center text-sm text-slate-500">
        卡包里还没有卡，先去添加你的卡 ›
      </Link>
    );
  }

  const steps = [...guideForBank(activeBank).steps, commonLastStep];

  return (
    <section>
      <SectionTitle title="去哪里截图" />
      <div className="surface p-4">
        {/* 分段切换：灰色底槽里，选中的那一段是白色胶囊 */}
        <div className="flex rounded-full bg-slate-100 p-1">
          {banks.map(({ bank, short }) => {
            const active = bank === activeBank;
            return (
              <button
                key={bank}
                type="button"
                onClick={() => setPicked(bank)}
                aria-pressed={active}
                className={`flex-1 rounded-full py-1.5 text-sm transition-colors ${
                  active
                    ? "bg-white font-semibold text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.12)]"
                    : "text-slate-500"
                }`}
              >
                {short}
              </button>
            );
          })}
        </div>

        <ol className="mt-4 space-y-3.5">
          {steps.map((text, index) => (
            <li key={text} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                {index + 1}
              </span>
              <p className="pt-0.5 text-sm text-slate-700">{text}</p>
            </li>
          ))}
        </ol>

        <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] text-slate-400">
          银行 App 改版后按钮名称可能变化，以实际界面为准
        </p>
      </div>
    </section>
  );
}
