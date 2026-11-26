"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import { formatMoney } from "@/lib/money";
import type { DailyAnswer } from "@/lib/types";
import CardThumb from "./cards/CardThumb";

interface Props {
  answer: DailyAnswer;
}

// 日常消费的推荐结果：用哪张卡、怎么付、预计省多少、要注意什么
export default function DailyAnswerCard({ answer }: Props) {
  // adopted：用户点了"就用这张"；showAlternative：用户点了"换一张"
  const [adopted, setAdopted] = useState(false);
  const [showAlternative, setShowAlternative] = useState(false);

  return (
    <div className="surface p-4">
      <p className="text-xs text-slate-500">
        {answer.merchant}（{answer.merchantCategory}）· {formatMoney(answer.spend)}
      </p>

      <div className="mt-3 flex items-center gap-3">
        <CardThumb face={faceOf(answer.cardId)} network={answer.network} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-slate-900">用 {answer.card}</p>
          <p className="text-xs text-slate-500">
            {answer.network} · {answer.paymentMethod} 支付
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-3 rounded-xl bg-emerald-50 px-3.5 py-3">
        <span className="text-[13px] text-emerald-800">预计优惠 · {answer.savingNote}</span>
        <span className="shrink-0 text-lg font-semibold tabular-nums text-emerald-700">
          约 {formatMoney(answer.expectedSaving)}
        </span>
      </div>

      <p className="mt-3 text-xs text-slate-500">
        刷完这笔后，活动本月还剩 {formatMoney(answer.remainingQuota)} / {formatMoney(answer.quotaCap)}
      </p>

      <ul className="mt-3 space-y-1.5">
        {answer.notes.map((note) => (
          <li key={note} className="flex gap-2.5 text-sm text-slate-600">
            <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
            {note}
          </li>
        ))}
      </ul>

      {showAlternative && (
        <div className="mt-3 flex items-start gap-3 rounded-xl bg-slate-50 px-3.5 py-3">
          <CardThumb face={faceOf(answer.alternative.cardId)} network={answer.network} />
          <div className="min-w-0 text-[13px]">
            <p className="font-medium text-slate-900">备选：{answer.alternative.card}</p>
            <p className="mt-0.5 text-slate-500">
              预计优惠约 {formatMoney(answer.alternative.expectedSaving)}，{answer.alternative.reason}
            </p>
          </div>
        </div>
      )}

      {adopted ? (
        <p className="mt-4 text-sm text-emerald-700">已记录：这次按推荐刷卡</p>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setShowAlternative(true)}
            className="rounded-full bg-slate-100 py-2.5 text-sm font-medium text-slate-700"
          >
            换一张
          </button>
          <button
            type="button"
            onClick={() => setAdopted(true)}
            className="rounded-full bg-slate-900 py-2.5 text-sm font-medium text-white"
          >
            就用这张
          </button>
        </div>
      )}
    </div>
  );
}
