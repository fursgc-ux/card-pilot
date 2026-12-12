// 示例核对报告（"用示例账单试试"）：假装从一张建行 11 月账单截图里识别出了 4 笔。
// M5 第 4 小步起，没返现的那一栏是 null（以前写 ¥0），和真核对报告一样；第 5 小步起，返少了的那笔带代码查出的原因。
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
      actualCashback: null,
      result: "mismatch",
      note: '账单上还没看到这笔的返现。最可能："境外餐饮商超笔笔 5% 返现"每月资金池 25 万元，用完即止，这笔可能没赶上。也可能："境外餐饮商超笔笔 5% 返现"要先报名，报名之前刷的不算。',
      reasons: [
        {
          kind: "quota",
          text: '"境外餐饮商超笔笔 5% 返现"每月资金池 25 万元，用完即止，这笔可能没赶上',
        },
        {
          kind: "enroll",
          text: '"境外餐饮商超笔笔 5% 返现"要先报名，报名之前刷的不算',
        },
      ],
      missingLines: [
        { key: "ccb-study-dining-5pct", amount: { amount: 987, currency: "CNY" } },
      ],
      scopeCampaignIds: ["ccb-study-dining-5pct"],
    },
    {
      id: "r2",
      date: "2026-11-21",
      merchant: "UBER *TRIP",
      spend: { amount: 1840, currency: "AUD" },
      expectedCashback: null,
      actualCashback: null,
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
      expectedCashback: null,
      actualCashback: null,
      result: "match",
      note: "上次核对已确认不在活动范围",
    },
  ],
};
