"use client";

import { useState } from "react";
import { cardById } from "@/lib/cards";

export interface ManualValues {
  merchant: string;
  amount: number; // 主单位（元），服务器换成最小单位存
  currency: "AUD";
  cardId: string;
  date: string;
}

interface Props {
  cardIds: string[]; // 只能从"我的卡"里选
  today: string;
  onSubmit: (values: ManualValues) => Promise<string | null>; // 返回错误提示，成功时返回 null
  onCancel: () => void;
}

// 手动补录：给刷实体卡、或者自动记账漏掉的交易用。存到服务器（M4 第 2 小步），补录的直接算已确认
export default function ManualEntryForm({
  cardIds,
  today,
  onSubmit,
  onCancel,
}: Props) {
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [cardId, setCardId] = useState(cardIds[0] ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(amount);
  const valid =
    merchant.trim() !== "" &&
    Number.isFinite(value) &&
    value > 0 &&
    cardId !== "";

  async function submit() {
    if (!valid || saving) return;
    setSaving(true);
    setError(
      await onSubmit({
        merchant: merchant.trim(),
        amount: value,
        currency: "AUD",
        cardId,
        date: today,
      }),
    );
    setSaving(false);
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
      <select
        value={cardId}
        onChange={(e) => setCardId(e.target.value)}
        className={inputStyle}
      >
        {cardIds.map((id) => (
          <option key={id} value={id}>
            {cardById(id)?.name ?? id}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="h-10 rounded-full bg-slate-100 text-sm font-medium text-slate-700"
        >
          取消
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!valid || saving}
          className="h-10 rounded-full bg-slate-900 text-sm font-medium text-white disabled:opacity-40"
        >
          {saving ? "保存中" : "保存"}
        </button>
      </div>
    </div>
  );
}
