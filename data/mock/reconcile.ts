// Mock 阶段的核对报告：假装从一张建行 11 月账单截图里识别出了 4 笔。
// 和交易页的数据对得上：预计返现合计 ¥13.63 = Woolworths ¥9.87 + PAFU ¥3.76 + DELICIOUS FOODCRAFT ¥0。

import type { ReconcileReport } from "@/lib/types";

export const mockReport: ReconcileReport = {
  cardId: "ccb-study-visa-platinum",
  period: "2026-11",
  campaignTitle: "餐饮商超 5% 返现",
  items: [
    {
      id: "r1",
      date: "2026-11-24",
      merchant: "Woolworths",
      spend: { amount: 4210, currency: "AUD" },
      expectedCashback: { amount: 987, currency: "CNY" },
      actualCashback: { amount: 0, currency: "CNY" },
      result: "mismatch",
      note: "账单上没有这笔的返现。可能是返现还没到账，也可能银行没把这家算进活动范围。",
    },
    {
      id: "r2",
      date: "2026-11-21",
      merchant: "UBER *TRIP",
      spend: { amount: 1840, currency: "AUD" },
      expectedCashback: null,
      actualCashback: { amount: 0, currency: "CNY" },
      result: "missing_record",
      note: "账单里有，交易记录里没有。可能是在 Uber App 里直接扣款，没经过 Apple Pay，所以没自动记下。",
    },
    {
      id: "r3",
      date: "2026-11-20",
      merchant: "PAFU",
      spend: { amount: 1600, currency: "AUD" },
      expectedCashback: { amount: 376, currency: "CNY" },
      actualCashback: { amount: 376, currency: "CNY" },
      result: "match",
      note: "",
    },
    {
      id: "r4",
      date: "2026-11-15",
      merchant: "DELICIOUS FOODCRAFT",
      spend: { amount: 1707, currency: "AUD" },
      expectedCashback: { amount: 0, currency: "CNY" },
      actualCashback: { amount: 0, currency: "CNY" },
      result: "match",
      note: "上次核对已确认不在活动范围",
    },
  ],
};
