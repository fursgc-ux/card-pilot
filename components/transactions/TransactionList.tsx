"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import { cardById } from "@/lib/cards";
import { formatMoney } from "@/lib/money";
import type {
  CashbackKind,
  TransactionRecord,
  TransactionSource,
  TransactionStatus,
} from "@/lib/types";
import CardThumb from "../cards/CardThumb";

const SOURCE_LABEL: Record<TransactionSource, string> = {
  apple_pay: "Apple Pay",
  sms: "短信",
  manual: "手动",
  chat: "对话",
  statement: "账单补记",
};

// 一笔交易的三种状态：自动记下（待确认）→ 短信对上金额（已确认）→ 账单核对过（已核对）
const STATUS_LABEL: Record<TransactionStatus, string> = {
  pending: "待确认",
  confirmed: "已确认",
  reconciled: "已核对",
};

// 待匹配：对不上、要用户处理，用红色（界面规范第 8 节）
const UNMATCHED_STYLE = "bg-red-50 text-red-600";

const STATUS_STYLE: Record<TransactionStatus, string> = {
  pending: "bg-slate-100 text-slate-500",
  confirmed: "bg-sky-50 text-sky-700",
  reconciled: "bg-emerald-50 text-emerald-700",
};

// 绿色＝返现，红色＝没报名、对不上，灰色＝没有或还不确定（界面规范第 8 节的颜色含义）
const CASHBACK_STYLE: Record<CashbackKind, string> = {
  expected: "text-emerald-600",
  received: "text-emerald-600",
  missed: "text-red-600",
  mismatch: "text-red-600",
  none: "text-slate-400",
  unknown: "text-slate-400",
};

interface Props {
  items: TransactionRecord[];
  myCardIds: string[];
  // 给认不出卡的交易选卡；返回错误提示，成功时返回 null。示例数据不给选
  onChooseCard?: (id: string, cardId: string) => Promise<string | null>;
  // 待匹配的那笔：选卡确认，或者删掉（第 5 小步）
  onConfirmClaim?: (id: string, cardId: string) => Promise<string | null>;
  onDeleteClaim?: (id: string) => Promise<string | null>;
}

// 待匹配（对话里说刷了，48 小时没等到 Apple Pay 或短信）：是真的就选卡确认，记错了就删掉。
// 删除要点两次，免得手滑
function ClaimActions({
  tx,
  myCardIds,
  onConfirm,
  onDelete,
}: {
  tx: TransactionRecord;
  myCardIds: string[];
  onConfirm: (id: string, cardId: string) => Promise<string | null>;
  onDelete: (id: string) => Promise<string | null>;
}) {
  const [cardId, setCardId] = useState(myCardIds[0] ?? "");
  const [saving, setSaving] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<string | null>) {
    setSaving(true);
    setError(await action());
    setSaving(false);
  }

  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-xs text-red-600">{tx.cashbackNote}</p>
      <select
        value={cardId}
        onChange={(e) => setCardId(e.target.value)}
        className="h-10 w-full rounded-full bg-slate-100 px-3.5 text-sm outline-none"
      >
        {myCardIds.map((id) => (
          <option key={id} value={id}>
            {cardById(id)?.short} {cardById(id)?.name ?? id}
          </option>
        ))}
      </select>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => run(() => onConfirm(tx.id, cardId))}
          disabled={saving || !cardId}
          className="h-10 flex-1 rounded-full bg-slate-900 text-sm font-medium text-white disabled:opacity-40"
        >
          是真的，用这张
        </button>
        <button
          type="button"
          onClick={() => (sure ? run(() => onDelete(tx.id)) : setSure(true))}
          disabled={saving}
          className={`h-10 shrink-0 rounded-full px-4 text-sm font-medium disabled:opacity-40 ${
            sure ? "bg-red-600 text-white" : "bg-slate-100 text-slate-700"
          }`}
        >
          {sure ? "确定删掉" : "记错了，删掉"}
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// 自动记账认不出是哪张卡时，在这一行里选一次；同一个钱包卡名以后自动认
function ChooseCard({
  tx,
  myCardIds,
  onChoose,
}: {
  tx: TransactionRecord;
  myCardIds: string[];
  onChoose: (id: string, cardId: string) => Promise<string | null>;
}) {
  const [cardId, setCardId] = useState(myCardIds[0] ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(await onChoose(tx.id, cardId));
    setSaving(false);
  }

  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-xs text-red-600">
        没认出是哪张卡{tx.cardLabel ? `（钱包里叫"${tx.cardLabel}"）` : ""}
        ，选一次以后就记住了
      </p>
      <div className="flex gap-2">
        <select
          value={cardId}
          onChange={(e) => setCardId(e.target.value)}
          className="h-10 min-w-0 flex-1 rounded-full bg-slate-100 px-3.5 text-sm outline-none"
        >
          {myCardIds.map((id) => (
            <option key={id} value={id}>
              {cardById(id)?.short} {cardById(id)?.name ?? id}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={saving || !cardId}
          className="h-10 shrink-0 rounded-full bg-slate-900 px-4 text-sm font-medium text-white disabled:opacity-40"
        >
          {saving ? "保存中" : "就是这张"}
        </button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

// 交易列表：左边小卡面告诉你是哪张卡刷的，右边是金额和状态
export default function TransactionList({
  items,
  myCardIds,
  onChooseCard,
  onConfirmClaim,
  onDeleteClaim,
}: Props) {
  if (!items.length)
    return (
      <div className="surface px-4 py-5 text-center text-sm text-slate-400">
        还没有交易
      </div>
    );
  return (
    <ul className="surface divide-y divide-slate-100 px-4">
      {items.map((tx) => {
        const card = tx.cardId ? cardById(tx.cardId) : undefined;
        return (
          <li key={tx.id} className="flex gap-3 py-3.5">
            <div className="pt-0.5">
              <CardThumb
                face={faceOf(tx.cardId ?? "")}
                network={card?.network ?? ""}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-sm font-medium text-slate-900">
                  {tx.merchant}
                </p>
                <p
                  className={`shrink-0 text-sm font-semibold tabular-nums ${tx.rebate ? "text-emerald-600" : ""}`}
                >
                  {tx.refund ? "−" : tx.rebate ? "+" : ""}
                  {formatMoney(tx.spend)}
                </p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className="truncate text-xs text-slate-500">
                  {card ? `${card.short} · ` : ""}
                  {tx.date}
                  {tx.time ? ` ${tx.time}` : ""} ·{" "}
                  {(tx.sources ?? [tx.source])
                    .map((source) => SOURCE_LABEL[source])
                    .join(" + ")}
                </p>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${
                    tx.unmatched ? UNMATCHED_STYLE : STATUS_STYLE[tx.status]
                  }`}
                >
                  {tx.unmatched ? "待匹配" : STATUS_LABEL[tx.status]}
                </span>
              </div>
              {tx.unmatched && onConfirmClaim && onDeleteClaim ? (
                <ClaimActions
                  tx={tx}
                  myCardIds={myCardIds}
                  onConfirm={onConfirmClaim}
                  onDelete={onDeleteClaim}
                />
              ) : !tx.cardId && onChooseCard ? (
                <ChooseCard
                  tx={tx}
                  myCardIds={myCardIds}
                  onChoose={onChooseCard}
                />
              ) : (
                <p
                  className={`mt-1 text-xs ${CASHBACK_STYLE[tx.cashbackKind]}`}
                >
                  {tx.cashbackNote}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
