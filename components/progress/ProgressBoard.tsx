"use client";

import { useState } from "react";
import type { CampaignProgress, TransactionRecord } from "@/lib/types";
import ManualEntryForm from "./ManualEntryForm";
import ProgressCard from "./ProgressCard";
import TransactionList from "./TransactionList";

interface Props {
  progress: CampaignProgress[];
  initialTransactions: TransactionRecord[];
  today: string;
}

export default function ProgressBoard({ progress, initialTransactions, today }: Props) {
  const [transactions, setTransactions] = useState(initialTransactions);
  const [adding, setAdding] = useState(false);
  const cardNames = Array.from(new Set(progress.map((p) => p.cardName)));

  return (
    <div className="space-y-6">
      <ul className="space-y-3">
        {progress.map((item) => (
          <ProgressCard key={item.id} item={item} today={today} />
        ))}
      </ul>

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-slate-700">最近交易</h2>
          {!adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="rounded-full border border-slate-300 px-3 py-1 text-xs text-slate-700"
            >
              + 手动补录
            </button>
          )}
        </div>
        {adding && (
          <ManualEntryForm
            cardNames={cardNames}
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
    </div>
  );
}
