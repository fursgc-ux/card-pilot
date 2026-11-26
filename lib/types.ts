import type { Money } from "./money";

// 系统判断出的用户意图：日常快速，或大额深度
export type Intent = "daily" | "big_purchase";

// 日常快速模式的回答
export interface DailyAnswer {
  kind: "daily";
  merchant: string;
  merchantCategory: string;
  spend: Money;
  cardId: string; // 推荐的卡（卡库 id），页面用它显示小卡面
  card: string;
  network: string;
  paymentMethod: string;
  expectedSaving: Money;
  savingNote: string;
  remainingQuota: Money;
  quotaCap: Money;
  notes: string[];
  alternative: {
    cardId: string;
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
  short: string; // 银行简称，如"建行"，用在空间不够的地方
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
  cardId: string; // 用卡片 id 关联，不用卡名：卡名可能改，id 不会变
  campaignTitle: string;
  enrolled: boolean;
  spent: Money; // 本周期已刷金额
  earned: Money; // 已返（预计 + 已核对）
  cap?: Money; // 周期上限，不设上限的活动没有这个字段
  endDate: string;
}

// 这笔交易的返现属于哪种情况，决定页面上用什么颜色显示
// expected 预计会返 / received 已到账 / none 没有返现 / unknown 还没算出来
export type CashbackKind = "expected" | "received" | "none" | "unknown";

export type TransactionSource = "apple_pay" | "sms" | "manual";
export type TransactionStatus = "pending" | "confirmed" | "reconciled";

// 一笔交易记录（示例数据已脱敏，只有卡片名称，没有卡号）
export interface TransactionRecord {
  id: string;
  date: string;
  merchant: string;
  spend: Money;
  cardId: string;
  source: TransactionSource;
  status: TransactionStatus;
  cashbackKind: CashbackKind;
  cashbackNote: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  answer?: Answer;
}

// ===== 返现核对 =====

// 账单上的一笔和交易记录对比的结果：
// match 一致 / mismatch 返现对不上 / missing_record 账单里有、交易记录里没有（漏记）
export type MatchResult = "match" | "mismatch" | "missing_record";

// 用户对需要确认的那几笔做的选择
// not_yet 返现还没到账 / out_of_scope 这家不在活动范围 / add 补进交易记录 / ignore 忽略
export type ReconcileDecision = "not_yet" | "out_of_scope" | "add" | "ignore";

export interface ReconcileItem {
  id: string;
  date: string;
  merchant: string;
  spend: Money;
  expectedCashback: Money | null; // 记录里预测的返现；漏记的交易没有预测
  actualCashback: Money; // 账单上实际返的钱
  result: MatchResult;
  note: string; // 原因推测或补充说明
}

// 一次核对报告：截图识别出的字段 + 匹配结果。截图本身不保存
export interface ReconcileReport {
  cardId: string;
  period: string; // 账单月份，如 2026-11
  campaignTitle: string;
  items: ReconcileItem[];
}
