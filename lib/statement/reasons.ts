// 返现比预计少（没到或只到一部分）时，代码查可能的原因（M5 第 5 小步）。
// 项目主人定（2026-12-09）：代码按顺序查，模型不判断。先查额度、到账期、报名（都能从记录和活动规则算出来），
// 最后看商户类别：银行按商户类别码判断算不算超市，这个码不告诉我们，模型也看不到，只能说类别是表里查到的还是猜的。
// 排序：有确凿证据的排前面（刷完还没几天，返现多半还没到），其余按检查顺序排。第一条就是"最可能"。
// 例：Woolworths 本来就在建行 5% 的范围里（项目主人指出），它的 5% 没到，更像是额度、资金池或到账期的事，不该先怀疑"不在活动范围"。

import type { CampaignRecord } from "../card-schema";
import { daysBetween } from "../dates";
import { convert, type FxTable } from "../fx";
import { findMerchantNote, merchantNotes } from "../merchants";
import { formatMoney, type Money } from "../money";
import { categoryOf } from "../transactions/category";
import {
  orderKey,
  periodId,
  type Period,
  type TxnCashback,
} from "../transactions/progress";
import { REBATE_DAYS } from "../transactions/rebate";
import type { Transaction } from "../transactions/types";
import type { ShortfallReason } from "../types";
import type { StatementRow } from "./types";

export interface ShortfallInput {
  tx: Transaction;
  missing: { key: string; amount: Money }[]; // 这笔还差的那几个活动（usageKey、预计返多少，人民币）
  campaigns: CampaignRecord[];
  transactions: Transaction[]; // 用户所有记录：算这笔之前同一周期已经用了多少额度
  perTxn: Record<string, TxnCashback>;
  unrecorded: StatementRow[]; // 账单上有、记录里没有的消费（这张卡）
  lastDate: string; // 截图里最晚的日期
  fx: FxTable;
}

function periodLabel(per: Period, date: string): string {
  const month = Number(date.slice(5, 7));
  switch (per) {
    case "周":
      return `${date} 那一周`;
    case "月":
      return `${month} 月`;
    case "季":
      return `${date.slice(0, 4)} 年第 ${Math.ceil(month / 3)} 季度`;
    case "年":
      return `${date.slice(0, 4)} 年`;
    case "活动期":
      return "整个活动期";
  }
}

export function shortfallReasons(input: ShortfallInput): ShortfallReason[] {
  const { tx, fx } = input;
  const fen = (m: Money) => convert(m, "CNY", fx).amount;
  const yuan = (amount: number) => formatMoney({ amount, currency: "CNY" });
  const lines = input.missing.flatMap((line) => {
    const c = input.campaigns.find((x) => x.id === line.key.split(":")[0]);
    return c ? [{ ...line, c }] : [];
  });
  const strong: ShortfallReason[] = [];
  const weak: ShortfallReason[] = [];

  // 1. 额度：每月、每季这类周期上限
  for (const { key, amount, c } of lines)
    for (const cap of c.caps) {
      if (cap.per === "笔") continue;
      const per = cap.per;
      const p = periodId(per, tx.localDate);
      const inPeriod = (date: string) => periodId(per, date) === p;
      const capFen = fen(cap.amount);
      const label = periodLabel(per, tx.localDate);
      // 这笔之前同一周期按记录已经用了多少，加上账单上没记上的消费可能占的。
      // 只按记录算的话，规则已经保证不超上限（超了预计里就不会有这个活动）；所以额度不够，只可能是没记上的消费占了
      if (c.reward.type !== "比例") continue;
      const rate = c.reward.rate;
      const rows = input.unrecorded.filter(
        (r) =>
          r.type === "purchase" && inPeriod(r.date) && r.date <= tx.localDate,
      );
      if (rows.length === 0) continue;
      const perTxnCap = c.caps.find((x) => x.per === "笔");
      const potential = rows.reduce(
        (sum, r) =>
          sum +
          Math.min(
            Math.floor(fen(r.amount) * rate),
            perTxnCap ? fen(perTxnCap.amount) : Infinity,
          ),
        0,
      );
      const before = input.transactions
        .filter(
          (t) =>
            t.id !== tx.id &&
            inPeriod(t.localDate) &&
            orderKey(t) < orderKey(tx),
        )
        .reduce(
          (sum, t) =>
            sum +
            (input.perTxn[t.id]?.expectedLines?.find((l) => l.key === key)
              ?.amount.amount ?? 0),
          0,
        );
      if (before + potential + fen(amount) > capFen) {
        const names = rows
          .slice(0, 2)
          .map((r) => r.description)
          .join("、");
        weak.push({
          kind: "cap",
          text: `账单上还有 ${rows.length} 笔没记上的消费（${names}${rows.length > 2 ? " 等" : ""}），要是也算进"${c.title}"，${label}的上限 ${yuan(capFen)} 到这笔就不够了`,
        });
      }
    }

  // 2. 资金池、名额
  for (const { c } of lines)
    if (c.quota)
      weak.push({
        kind: "quota",
        text: `"${c.title}"${c.quota}，这笔可能没赶上`,
      });

  // 3. 到账期：返现比消费晚几天，截图最后一天离刷卡还没几天，多半是还没到
  const days = daysBetween(tx.localDate, input.lastDate);
  if (days < REBATE_DAYS)
    strong.push({
      kind: "timing",
      text:
        days <= 0
          ? "这笔是截图里最后一天刷的，返现一般晚几天才到"
          : `刷完到截图里最后一天才 ${days} 天，返现一般晚几天才到`,
    });

  // 4. 报名：报名之前刷的不算（我们不知道是哪天报的名，只能提一句）
  for (const { c } of lines)
    if (c.needEnroll === "需要")
      weak.push({
        kind: "enroll",
        text: `"${c.title}"要先报名，报名之前刷的不算`,
      });
    else if (c.needEnroll === "未确认")
      weak.push({
        kind: "enroll",
        text: `"${c.title}"可能要报名（条款没写清），报名之前刷的可能不算`,
      });

  // 5. 类别：只看按类别认的活动。商户表里提醒过的，或者类别是模型猜的
  const info = categoryOf(tx);
  for (const { c } of lines) {
    if (c.merchants.include === "不限" || !info.category) continue;
    const note = findMerchantNote(merchantNotes, tx.merchant);
    if (note?.doubtfulCategories.includes(info.category))
      weak.push({ kind: "category", text: note.note });
    else if (info.guessed)
      weak.push({
        kind: "category",
        text: `这家店按${info.category}算是模型猜的；银行按商户类别码判断，要是不算${info.category}，"${c.title}"就拿不到`,
      });
  }

  const seen = new Set<string>();
  return [...strong, ...weak].filter(
    (r) => !seen.has(r.text) && seen.add(r.text),
  );
}
