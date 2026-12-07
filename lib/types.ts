import type { AgentAnswer } from "./agent/types";
import type { Money } from "./money";

// 系统判断出的用户意图：日常快速，或大额深度
export type Intent = "daily" | "big_purchase";

// 日常快速模式的回答卡片：全部由代码从规则引擎的结果生成，数字不经过模型（lib/answer/view.ts）
export interface DailyAnswer {
  kind: "daily";
  merchant: string;
  merchantCategory: string | null;
  spend: Money;
  cardId: string; // 推荐的卡（卡库 id），页面用它显示小卡面
  card: string;
  network: string;
  paymentMethod: string;
  expectedSaving: Money;
  savingNote: string; // 这笔算了哪几个活动，如"留学餐饮商超 5% + 畅享 1%"
  quotaLines: string[]; // 刷完这笔后，各活动本期还剩多少
  notes: string[]; // 要注意的事：没报名、额度用完、商户可能不在范围、入账方式没确认
  fxNote: string; // 汇率说明，金额都是估算
  alternative: {
    cardId: string;
    card: string;
    network: string;
    paymentMethod: string;
    expectedSaving: Money;
    reason: string;
  } | null;
}

// 大额、提前计划的消费：不是"现在就付"，给一张方案卡（第 5 步项目主人定：不放"就用这张 / 换一张"）。
// 卡内权益和综合方案由代码从规则结果生成；外部优惠要联网查，第 6 步再加。
export interface BigPurchaseAnswer {
  kind: "big_purchase";
  title: string; // 如"这笔 A$1,999.00 的省钱方案"
  subtitle?: string; // 商户、类别
  cardBenefits: { title: string; detail: string }[];
  externalDeals: { title: string; detail: string }[];
  plan: string[];
}

export type Answer = DailyAnswer | BigPurchaseAnswer;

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
  // 从真实交易算的进度才有这几项（M4 第 4 小步，lib/transactions/progress.ts）；示例数据没有，页面照旧显示
  periodLabel?: string; // 上面的已刷、已返是哪个周期的："本月""活动期内"
  capLabel?: string; // "每月上限"
  pending?: Money; // 已返里还没确认的部分
  enrollUnconfirmed?: boolean; // 要不要报名官方没写清楚，按不用报名算
}

// 这笔交易的返现属于哪种情况，决定页面上用什么颜色显示
// expected 预计会返 / received 已到账 / missed 没报名所以没返（红色）/ mismatch 已到账但和预计对不上（红色，等用户核对）
// none 没有返现 / unknown 还没算出来
export type CashbackKind =
  "expected" | "received" | "missed" | "mismatch" | "none" | "unknown";

// chat：用户在对话里说"刚刚刷了"、当天又没找到这笔的记账时，先替他记下，等 Apple Pay 或短信对上（M4 第 5 小步）
export type TransactionSource = "apple_pay" | "sms" | "manual" | "chat";
export type TransactionStatus = "pending" | "confirmed" | "reconciled";

// 交易页上的一笔交易（示例数据已脱敏，只有卡片名称，没有卡号）。
// 真实记录存在 lib/transactions/ 的 Transaction 里，页面用的是从它换出来的这一份（lib/transactions/view.ts）
export interface TransactionRecord {
  id: string;
  date: string;
  time?: string | null; // 手机本地时间 HH:mm
  merchant: string;
  spend: Money;
  cardId: string | null; // 自动记账认不出是哪张卡时为空，等用户选
  cardLabel?: string; // 钱包里的卡名：认不出卡时给用户看，帮他想起是哪张
  refund?: boolean;
  rebate?: boolean; // 一条没配上消费的返利到账（M5 第 2 小步）：金额前面加"+"
  source: TransactionSource;
  sources?: TransactionSource[]; // 报过这笔的所有来源（Apple Pay 和短信对上时两个都有）
  status: TransactionStatus;
  cashbackKind: CashbackKind;
  cashbackNote: string;
  // 对话里说的那笔，48 小时没等到 Apple Pay 或短信对上：显示"待匹配"，让用户选卡确认或删掉（M4 第 5 小步）
  unmatched?: boolean;
}

// 联网比价（第 6b 步）的状态：页面拿它画比价卡（查价中显示进度，查完换成比价结果）
export interface AgentState {
  status: "running" | "done" | "failed";
  progress: string; // 最新一条进度提示
  answer?: AgentAnswer;
  reply?: string; // 没查到时给用户的话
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
