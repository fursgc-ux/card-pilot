// Mock 阶段交易页的数据（活动进度 + 交易记录）：全部为示例，数字之间保持一致，方便检查页面逻辑。
// 建行活动已返 ¥13.63 = Woolworths ¥9.87 + PAFU ¥3.76（DELICIOUS FOODCRAFT 核对后发现不在活动范围，已剔除）

import type { CampaignProgress, TransactionRecord } from "@/lib/types";

// 固定"今天"，让示例里的剩余天数稳定可复现
export const MOCK_TODAY = "2026-11-26";

export const progressItems: CampaignProgress[] = [
  {
    id: "ccb-dining",
    cardId: "ccb-study-visa-platinum",
    campaignTitle: "餐饮商超 5% 返现",
    enrolled: true,
    spent: { amount: 5810, currency: "AUD" },
    earned: { amount: 1363, currency: "CNY" },
    cap: { amount: 10000, currency: "CNY" },
    endDate: "2026-12-31",
  },
  {
    id: "icbc-overseas",
    cardId: "icbc-travel-visa-gold",
    campaignTitle: "境外消费 2% 返现",
    enrolled: false,
    spent: { amount: 10530, currency: "AUD" },
    earned: { amount: 0, currency: "CNY" },
    cap: { amount: 30000, currency: "CNY" },
    endDate: "2026-11-30",
  },
  {
    id: "boc-every",
    cardId: "boc-zhuojun-visa-aud",
    campaignTitle: "境外笔笔返 1%",
    enrolled: true,
    spent: { amount: 0, currency: "AUD" },
    earned: { amount: 0, currency: "CNY" },
    endDate: "2026-12-31",
  },
];

export const transactions: TransactionRecord[] = [
  {
    id: "t5",
    date: "2026-11-24",
    merchant: "Woolworths",
    spend: { amount: 4210, currency: "AUD" },
    cardId: "ccb-study-visa-platinum",
    source: "apple_pay",
    status: "confirmed",
    cashbackKind: "expected",
    cashbackNote: "预计返 ¥9.87",
  },
  {
    id: "t4",
    date: "2026-11-22",
    merchant: "Kmart",
    spend: { amount: 8530, currency: "AUD" },
    cardId: "icbc-travel-visa-gold",
    source: "apple_pay",
    status: "confirmed",
    cashbackKind: "none",
    cashbackNote: "活动未报名，无返现",
  },
  {
    id: "t3",
    date: "2026-11-20",
    merchant: "PAFU",
    spend: { amount: 1600, currency: "AUD" },
    cardId: "ccb-study-visa-platinum",
    source: "apple_pay",
    status: "reconciled",
    cashbackKind: "received",
    cashbackNote: "已到账 ¥3.76，与预计一致",
  },
  {
    id: "t2",
    date: "2026-11-18",
    merchant: "Myki 充值",
    spend: { amount: 2000, currency: "AUD" },
    cardId: "icbc-travel-visa-gold",
    source: "sms",
    status: "confirmed",
    cashbackKind: "none",
    cashbackNote: "活动未报名，无返现",
  },
  {
    id: "t1",
    date: "2026-11-15",
    merchant: "DELICIOUS FOODCRAFT",
    spend: { amount: 1707, currency: "AUD" },
    cardId: "ccb-study-visa-platinum",
    source: "manual",
    status: "reconciled",
    cashbackKind: "none",
    cashbackNote: "核对发现不在活动范围，已从进度中剔除",
  },
];
