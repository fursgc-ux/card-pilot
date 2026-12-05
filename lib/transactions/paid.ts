// 对话里"刚刚刷了 58"要用的今天的记录（M4 第 5 小步，PRD F2 时态；项目主人定"当天都算"）。
// 返现说明、额度都用第 4 小步从交易记录算好的结果，和交易页上看到的一样；这里只是挑出今天的、换成工具要的格式。

import { convert, type FxTable } from "../fx";
import { formatMoney } from "../money";
import type { PaidRecord } from "../tools/types";
import { openClaim } from "./claims";
import type { ProgressResult } from "./progress";
import { seenBy, type Transaction } from "./types";

const newestFirst = (a: Transaction, b: Transaction) =>
  `${b.localDate} ${b.localTime ?? ""}`.localeCompare(
    `${a.localDate} ${a.localTime ?? ""}`,
  );

export function paidToday(
  all: Transaction[],
  result: Pick<ProgressResult, "perTxn" | "progress">,
  today: string, // 墨尔本当天的日期（不用演示日期：记录上的日期是手机的真实日期）
  fx: FxTable,
): PaidRecord[] {
  return all
    .filter((t) => t.localDate === today && t.kind === "purchase")
    .sort(newestFirst)
    .map((t) => {
      const waiting = openClaim(t);
      const cashback = result.perTxn[t.id];
      const keys = cashback?.counted ?? [];
      // 这笔算进的活动，现在额度还剩多少（和交易页的进度卡片同一份数）
      const quota = result.progress
        .filter((p) => keys.includes(p.id))
        .map((p) => {
          const head = `${p.campaignTitle}：${p.periodLabel ?? ""}已返 ${formatMoney(p.earned)}`;
          if (!p.cap) return `${head}，不设上限`;
          const used = convert(p.earned, p.cap.currency, fx).amount;
          const left = {
            amount: Math.max(0, p.cap.amount - used),
            currency: p.cap.currency,
          };
          return `${head}，${p.capLabel ?? "上限"} ${formatMoney(p.cap)}，${left.amount > 0 ? `还剩 ${formatMoney(left)}` : "额度已用完"}`;
        });
      return {
        cardId: t.cardId,
        amount: t.amount,
        merchant: t.merchant,
        auto: seenBy(t).some((s) => s === "apple_pay" || s === "sms"),
        waiting,
        ...(waiting || !cashback ? {} : { cashback: cashback.note }),
        ...(quota.length ? { quota } : {}),
      };
    });
}
