import { faceOf } from "@/data/mock/card-faces";
import { cardById } from "@/data/mock/cards";
import { formatMoney } from "@/lib/money";
import type { CashbackKind, TransactionRecord, TransactionSource, TransactionStatus } from "@/lib/types";
import CardThumb from "../cards/CardThumb";

const SOURCE_LABEL: Record<TransactionSource, string> = {
  apple_pay: "Apple Pay",
  sms: "短信",
  manual: "手动",
};

// 一笔交易的三种状态：自动记下（待确认）→ 短信对上金额（已确认）→ 账单核对过（已核对）
const STATUS_LABEL: Record<TransactionStatus, string> = {
  pending: "待确认",
  confirmed: "已确认",
  reconciled: "已核对",
};

const STATUS_STYLE: Record<TransactionStatus, string> = {
  pending: "bg-slate-100 text-slate-500",
  confirmed: "bg-sky-50 text-sky-700",
  reconciled: "bg-emerald-50 text-emerald-700",
};

const CASHBACK_STYLE: Record<CashbackKind, string> = {
  expected: "text-emerald-600",
  received: "text-emerald-600",
  none: "text-slate-400",
  unknown: "text-slate-400",
};

interface Props {
  items: TransactionRecord[];
}

// 交易列表：左边小卡面告诉你是哪张卡刷的，右边是金额和状态
export default function TransactionList({ items }: Props) {
  return (
    <ul className="surface divide-y divide-slate-100 px-4">
      {items.map((tx) => {
        const card = cardById(tx.cardId);
        return (
          <li key={tx.id} className="flex gap-3 py-3.5">
            <div className="pt-0.5">
              <CardThumb face={faceOf(tx.cardId)} network={card?.network ?? ""} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-sm font-medium text-slate-900">{tx.merchant}</p>
                <p className="shrink-0 text-sm font-semibold tabular-nums">{formatMoney(tx.spend)}</p>
              </div>
              <div className="mt-0.5 flex items-center justify-between gap-2">
                <p className="truncate text-xs text-slate-500">
                  {card?.short} · {tx.date} · {SOURCE_LABEL[tx.source]}
                </p>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] ${STATUS_STYLE[tx.status]}`}>
                  {STATUS_LABEL[tx.status]}
                </span>
              </div>
              <p className={`mt-1 text-xs ${CASHBACK_STYLE[tx.cashbackKind]}`}>{tx.cashbackNote}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
