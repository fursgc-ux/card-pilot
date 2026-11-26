"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/money";
import type { DailyAnswer } from "@/lib/types";

interface Props {
  answer: DailyAnswer;
}

export default function DailyAnswerCard({ answer }: Props) {
  // adopted：用户点了"就用这张"；showAlternative：用户点了"换一张"
  const [adopted, setAdopted] = useState(false);
  const [showAlternative, setShowAlternative] = useState(false);

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs text-slate-500">
        {answer.merchant}（{answer.merchantCategory}）· {formatMoney(answer.spend)}
      </p>

      <div>
        <p className="text-base font-semibold text-slate-900">
          用 {answer.card}（{answer.network}）
        </p>
        <p className="text-sm text-slate-600">支付方式：{answer.paymentMethod}</p>
      </div>

      <div className="flex items-baseline justify-between rounded-xl bg-emerald-50 px-3 py-2">
        <span className="text-sm text-emerald-800">预计优惠 · {answer.savingNote}</span>
        <span className="text-lg font-semibold text-emerald-700">
          约 {formatMoney(answer.expectedSaving)}
        </span>
      </div>

      <p className="text-sm text-slate-600">
        刷完这笔后，该活动本月剩余额度：{formatMoney(answer.remainingQuota)} /{" "}
        {formatMoney(answer.quotaCap)}
      </p>

      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
        {answer.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>

      {showAlternative && (
        <div className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700">
          <p className="font-medium">
            备选：{answer.alternative.card}（{answer.alternative.paymentMethod}）
          </p>
          <p>
            预计优惠约 {formatMoney(answer.alternative.expectedSaving)}，{answer.alternative.reason}
          </p>
        </div>
      )}

      {adopted ? (
        <p className="text-sm text-emerald-700">已记录：这次按推荐刷卡</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setAdopted(true)}
            className="rounded-xl bg-slate-900 py-2 text-sm font-medium text-white"
          >
            就用这张
          </button>
          <button
            type="button"
            onClick={() => setShowAlternative(true)}
            className="rounded-xl border border-slate-300 py-2 text-sm font-medium text-slate-700"
          >
            换一张
          </button>
        </div>
      )}
    </div>
  );
}
