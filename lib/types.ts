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

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  answer?: Answer;
}
