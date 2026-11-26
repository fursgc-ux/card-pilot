"use client";

import { useState } from "react";
import type { TransactionRecord } from "@/lib/types";

interface Props {
  cardNames: string[];
  today: string;
  onAdd: (tx: TransactionRecord) => void;
  onCancel: () => void;
}

// 手动补录：给刷实体卡、或者自动记账漏掉的交易用
export default function ManualEntryForm({ cardNames, today, onAdd, onCancel }: Props) {
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [cardName, setCardName] = useState(cardNames[0] ?? "");

  const value = Number(amount);
  const valid = merchant.trim() !== "" && Number.isFinite(value) && value > 0 && cardName !== "";

  function submit() {
    if (!valid) return;
    onAdd({
      id: crypto.randomUUID(),
      date: today,
      merchant: merchant.trim(),
      // 输入的是"元"，存的时候换成"分"，四舍五入避免小数误差
      spend: { amount: Math.round(value * 100), currency: "AUD" },
      cardName,
      source: "manual",
      status: "confirmed",
      cashbackNote: "返现待计算（接入规则计算后自动算出）",
    });
  }

  const inputStyle = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";

  return (
    <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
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
      <select value={cardName} onChange={(e) => setCardName(e.target.value)} className={inputStyle}>
        {cardNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={!valid}
          className="rounded-xl bg-slate-900 py-2 text-sm text-white disabled:opacity-40"
        >
          保存
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-xl border border-slate-300 py-2 text-sm text-slate-700"
        >
          取消
        </button>
      </div>
    </div>
  );
}
