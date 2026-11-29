"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import { formatMoney } from "@/lib/money";
import type { DailyAnswer } from "@/lib/types";
import CardThumb from "./cards/CardThumb";

interface Props {
  answer: DailyAnswer;
}

// 记下用户点了"就用这张"还是"换一张"，用来算推荐被采纳的比例。
// 现在只记到服务器日志，M4 接数据库后再正式存。不带用户说的原话。
function logChoice(event: "就用这张" | "换一张", answer: DailyAnswer) {
  void fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event,
      cardId: answer.cardId,
      alternativeCardId: answer.alternative?.cardId ?? null,
      merchant: answer.merchant,
    }),
  }).catch(() => {});
}

// 日常消费的结论卡：用哪张卡、怎么付、预计省多少、要注意什么。数字全部来自规则计算
export default function DailyAnswerCard({ answer }: Props) {
  // adopted：用户点了"就用这张"；showAlternative：用户点了"换一张"
  const [adopted, setAdopted] = useState(false);
  const [showAlternative, setShowAlternative] = useState(false);
  const alternative = answer.alternative;

  return (
    <div className="surface p-4">
      <p className="text-xs text-slate-500">
        {answer.merchant}
        {answer.merchantCategory ? `（${answer.merchantCategory}）` : ""} ·{" "}
        {formatMoney(answer.spend)}
      </p>

      <div className="mt-3 flex items-center gap-3">
        <CardThumb face={faceOf(answer.cardId)} network={answer.network} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-slate-900">
            用 {answer.card}
          </p>
          <p className="text-xs text-slate-500">
            {answer.network} · {answer.paymentMethod}
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-baseline justify-between gap-3 rounded-xl bg-emerald-50 px-3.5 py-3">
        <span className="min-w-0 text-[13px] text-emerald-800">
          预计优惠 · {answer.savingNote}
        </span>
        <span className="shrink-0 text-lg font-semibold tabular-nums text-emerald-700">
          约 {formatMoney(answer.expectedSaving)}
        </span>
      </div>

      {answer.quotaLines.length > 0 && (
        <ul className="mt-3 space-y-1">
          {answer.quotaLines.map((line) => (
            <li key={line} className="text-xs text-slate-500">
              {line}
            </li>
          ))}
        </ul>
      )}

      {answer.notes.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {answer.notes.map((note) => (
            <li key={note} className="flex gap-2.5 text-sm text-slate-600">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
              {note}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 text-[11px] text-slate-400">{answer.fxNote}</p>

      {showAlternative && alternative && (
        <div className="mt-3 flex items-start gap-3 rounded-xl bg-slate-50 px-3.5 py-3">
          <CardThumb
            face={faceOf(alternative.cardId)}
            network={alternative.network}
          />
          <div className="min-w-0 text-[13px]">
            <p className="font-medium text-slate-900">
              备选：{alternative.card}
            </p>
            <p className="mt-0.5 text-slate-500">
              {alternative.paymentMethod} · 预计优惠约{" "}
              {formatMoney(alternative.expectedSaving)}，{alternative.reason}
            </p>
          </div>
        </div>
      )}

      {adopted ? (
        <p className="mt-4 text-sm text-emerald-700">已记录：这次按推荐刷卡</p>
      ) : (
        <div
          className={`mt-4 grid gap-2 ${alternative ? "grid-cols-2" : "grid-cols-1"}`}
        >
          {alternative && (
            <button
              type="button"
              disabled={showAlternative}
              onClick={() => {
                setShowAlternative(true);
                logChoice("换一张", answer);
              }}
              className="h-10 rounded-full bg-slate-100 text-sm font-medium text-slate-700 disabled:opacity-50"
            >
              换一张
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAdopted(true);
              logChoice("就用这张", answer);
            }}
            className="h-10 rounded-full bg-slate-900 text-sm font-medium text-white"
          >
            就用这张
          </button>
        </div>
      )}
    </div>
  );
}
