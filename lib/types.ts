import type { Money } from "./money";

// 系统判断出的用户意图：日常快速，或大额深度
export type Intent = "daily" | "big_purchase";

// 日常快速模式的回答
export interface DailyAnswer {
  kind: "daily";
  merchant: string;
  merchantCategory: string;
  spend: Money;
  card: string;
  network: string;
  paymentMethod: string;
  expectedSaving: Money;
  savingNote: string;
  remainingQuota: Money;
  quotaCap: Money;
  notes: string[];
  alternative: {
    card: string;
    paymentMethod: string;
    expectedSaving: Money;
    reason: string;
  };
}

// 大额深度模式的回答：卡内权益（确定）、外部优惠（需核实）、综合方案
export interface BigPurchaseAnswer {
  kind: "big_purchase";
  item: string;
  cardBenefits: { title: string; detail: string }[];
  externalDeals: { title: string; detail: string }[];
  plan: string[];
}

export type Answer = DailyAnswer | BigPurchaseAnswer;

// 卡库里的一张卡（只记卡片产品信息，不涉及任何个人卡号）
export interface CardProduct {
  id: string;
  bank: string;
  name: string;
  network: "Visa" | "Mastercard" | "银联" | "运通";
  currencyType: string; // 如"多币种"或"单一外币（澳元）"
}

// 一张卡上的一个活动。卡和活动分开存：一张卡可以有多个活动
export interface Campaign {
  id: string;
  cardId: string;
  title: string;
  summary: string; // 比例、门槛、上限的简要说明
  needEnroll: boolean;
  startDate: string;
  endDate: string;
  sourceType: "官方" | "社区";
  verifiedAt: string;
}

// 一个活动在本周期内的进度
export interface CampaignProgress {
  id: string;
  cardName: string;
  campaignTitle: string;
  enrolled: boolean;
  spent: Money; // 本周期已刷金额
  earned: Money; // 已返（预计 + 已核对）
  cap?: Money; // 周期上限，不设上限的活动没有这个字段
  endDate: string;
}

export type TransactionSource = "apple_pay" | "sms" | "manual";
export type TransactionStatus = "pending" | "confirmed" | "reconciled";

// 一笔交易记录（示例数据已脱敏，只有卡片名称，没有卡号）
export interface TransactionRecord {
  id: string;
  date: string;
  merchant: string;
  spend: Money;
  cardName: string;
  source: TransactionSource;
  status: TransactionStatus;
  cashbackNote: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  answer?: Answer;
}
