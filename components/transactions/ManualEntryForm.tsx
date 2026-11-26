"use client";

import { useState } from "react";
import { cardById } from "@/data/mock/cards";
import type { TransactionRecord } from "@/lib/types";

interface Props {
  cardIds: string[]; // 只能从"我的卡"里选
  today: string;
  onAdd: (tx: TransactionRecord) => void;
  onCancel: () => void;
}

// 手动补录：给刷实体卡、或者自动记账漏掉的交易用
export default function ManualEntryForm({ cardIds, today, onAdd, onCancel }: Props) {
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [cardId, setCardId] = useState(cardIds[0] ?? "");

  const value = Number(amount);
  const valid = merchant.trim() !== "" && Number.isFinite(value) && value > 0 && cardId !== "";

  function submit() {
    if (!valid) return;
    onAdd({
      id: crypto.randomUUID(),
      date: today,
      merchant: merchant.trim(),
      // 输入的是"元"，存的时候换成"分"，四舍五入避免小数误差
      spend: { amount: Math.round(value * 100), currency: "AUD" },
      cardId,
      source: "manual",
      status: "confirmed",
      cashbackKind: "unknown",
      cashbackNote: "返现待计算（接入规则计算后自动算出）",
    });
  }

  const inputStyle =
    "w-full rounded-xl bg-slate-100 px-3.5 py-2.5 text-sm outline-none placeholder:text-slate-400 focus:bg-slate-50 focus:ring-2 focus:ring-slate-900/10";

  return (
    <div className="surface mb-3 space-y-2.5 p-4">
      <p className="text-sm font-medium">补录一笔交易</p>
      <input
        value={merchant}
        onChange={(e) => setMerchant(e.target.value)}
        placeholder="商户，比如 Coles"
        className={inputStyle}
      />
      <input
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="金额（澳元）"
        inputMode="decimal"
        className={inputStyle}
      />
      <select value={cardId} onChange={(e) => setCardId(e.target.value)} className={inputStyle}>
        {cardIds.map((id) => (
          <option key={id} value={id}>
            {cardById(id)?.name ?? id}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full bg-slate-100 py-2.5 text-sm font-medium text-slate-700"
        >
          取消
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!valid}
          className="rounded-full bg-slate-900 py-2.5 text-sm font-medium text-white disabled:opacity-40"
        >
          保存
        </button>
      </div>
    </div>
  );
}
