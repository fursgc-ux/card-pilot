"use client";

import Link from "next/link";
import { useState } from "react";
import type { CampaignProgress, TransactionRecord } from "@/lib/types";
import ManualEntryForm from "./ManualEntryForm";
import ProgressCard from "./ProgressCard";
import TransactionList from "./TransactionList";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  progress: CampaignProgress[];
  initialTransactions: TransactionRecord[];
  myCardIds: string[];
  today: string;
}

// 交易页：上面是已报名活动的进度（横向滑动），下面是交易记录
export default function TransactionsBoard({ progress, initialTransactions, myCardIds, today }: Props) {
  const [transactions, setTransactions] = useState(initialTransactions);
  const [adding, setAdding] = useState(false);
  // 只看已报名的活动；没报名的在卡包页处理，这里不展示
  const enrolled = progress.filter((item) => item.enrolled);

  return (
    <>
      <section>
        <SectionTitle title="活动进度" count={enrolled.length} />
        {enrolled.length > 0 ? (
          // 横向滑动的卡片：左右贴到屏幕边缘，后面的卡露出一截，提示还能往右滑。
          // pb-3 给卡片阴影留空间，-mb-3 再把这段空间抵消掉，分区间距保持统一
          <ul className="-mx-5 -mb-3 flex snap-x snap-mandatory scroll-px-5 items-stretch gap-3 overflow-x-auto px-5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {enrolled.map((item) => (
              <ProgressCard key={item.id} item={item} today={today} />
            ))}
          </ul>
        ) : (
          <Link href="/cards" className="surface block px-4 py-5 text-center text-sm text-slate-500">
            还没有报名的活动，去卡包看看 ›
          </Link>
        )}
      </section>

      <section>
        <SectionTitle
          title="最近交易"
          action={
            !adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
              >
                + 手动补录
              </button>
            )
          }
        />
        {adding && (
          <ManualEntryForm
            cardIds={myCardIds}
            today={today}
            onAdd={(tx) => {
              setTransactions((prev) => [tx, ...prev]);
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        )}
        <TransactionList items={transactions} />
      </section>
    </>
  );
}
