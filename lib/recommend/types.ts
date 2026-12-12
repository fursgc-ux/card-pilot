// 规则计算引擎的输入和输出。
// 引擎只做计算、只输出结构化结果；"用大白话解释为什么"留给大模型，
// 大模型只能引用这里算出来的数字，不能自己生成数字。

import type { MerchantExclusion } from "./exclusion";
import type { CampaignLevel, CampaignRecord } from "../card-schema";
import type { FxTable } from "../fx";
import type { Money } from "../money";

// 商户类别：活动条款里限定的类别都要在这个清单里，大模型从用户的话里也只能抽出这些类别
export const MERCHANT_CATEGORIES = [
  "超市",
  "餐饮",
  "交通",
  "购物",
  "电子产品",
  "教育",
  "留学租房",
  "机票",
  "酒店",
  "娱乐",
  "其他",
] as const;
export type MerchantCategory = (typeof MERCHANT_CATEGORIES)[number];

// 用户这次要付的一笔钱
export interface SpendQuery {
  amount: Money; // 商户收的金额和币种，如 58 澳元
  merchant?: string; // 商户名，如 Coles
  category?: MerchantCategory; // 商户类别；不知道就不填，相关活动会标"可能适用"
  region: string; // 消费地，如"澳大利亚"
  channel: "线下" | "线上";
  applePayAccepted: boolean; // 商户收不收 Apple Pay（线下默认收）
  date: string; // 消费日期，判断活动是否有效
}

export type CapPer = CampaignRecord["caps"][number]["per"];
export type SpendPeriod = "月" | "季" | "活动期";

// 某个活动在当前周期里已经用掉多少：从交易记录算出来（M4 第 4 小步，lib/transactions/progress.ts），评测里手填
export interface CampaignUsage {
  earned?: Partial<Record<CapPer, Money>>; // 本周、本月、本年……已经返了多少（含待确认）
  spent?: Partial<Record<SpendPeriod, Money>>; // 本月、本季……已经刷了多少，用于累计门槛
  // earned 里还没确认的部分（只有 Apple Pay、短信还没到，或预授权）。引擎不用它，只用来告诉用户"其中多少还没确认"
  pendingEarned?: Partial<Record<CapPer, Money>>;
}

// 用户自己的情况：有哪些卡、报名了哪些活动、各活动用了多少额度
export interface UserState {
  cardIds: string[];
  enrolledCampaignIds: string[];
  // 键是 usageKey()：按户算的活动用活动 id；按卡算的用"活动 id:卡 id"
  usage: Record<string, CampaignUsage>;
  // 核对账单时确认过"这家店不在这个活动范围"的（M5 第 5 小步）：这家店的这个活动按不适用算
  excluded?: MerchantExclusion[];
}

export type PaymentMethod = "Apple Pay" | "刷实体卡" | "网页填卡";

// 一条活动对这笔消费的计算结果
export type RewardStatus =
  | "计入" // 算进了这笔的返现
  | "未报名" // 适用，但用户还没报名
  | "不可叠加" // 适用，但条款写明不能和已计入的某条活动同享
  | "已封顶" // 适用，但额度用完了
  | "未达门槛" // 适用，但金额不够
  | "可能适用" // 信息不够，判断不了（如不知道商户类别）
  | "不适用"; // 地区、渠道、商户不符

export interface RewardLine {
  campaignId: string;
  title: string;
  level: CampaignLevel;
  status: RewardStatus;
  amount: Money; // 这笔能返多少（活动自己的币种）；不计入的写 0，未报名的写报名后能拿的
  amountCny: Money; // 换成人民币，用来跨卡比较
  reasons: string[]; // 说明，如"每笔最多返 ¥50，这笔被截到 ¥50"
  capRemaining?: Money; // 算完这笔后，最紧的那条上限还剩多少
  uncappedCny?: Money; // 被每周、每月这类额度截住时，额度没用掉的话本来能返多少（人民币）
  needEnroll: CampaignRecord["needEnroll"];
  sourceType: CampaignRecord["source"]["type"];
}

// 一张卡用某种支付方式付这笔的结果
export interface CardOption {
  cardId: string;
  method: PaymentMethod;
  posted: Money; // 入账金额（按估算汇率）
  fxFee: Money | null; // 货币转换费（人民币）；null 表示费率未确认
  rewards: RewardLine[]; // 计入的
  others: RewardLine[]; // 没计入的，附原因
  saving: Money; // 实际省下 = 计入的返现 − 手续费，统一人民币
  savingIfEnrolled: Money; // 把需要报名的都报上，这笔最多能省多少
  enrollForMore: { campaignId: string; title: string }[]; // 要省到上面那个数，得报哪几个活动
  warnings: string[]; // 要提醒用户的事，如"入账方式未确认"
}

export interface Recommendation {
  query: SpendQuery;
  options: CardOption[]; // 每张卡取最划算的支付方式，按实际省下从多到少排
  best: CardOption | null;
  alternative: CardOption | null; // 第二选择（另一张卡）
  // 报名后能多省的提示：哪张卡、要报哪几个活动、比现在的第一名多省多少
  enrollTip: {
    cardId: string;
    campaigns: { campaignId: string; title: string }[];
    extra: Money;
  } | null;
  fx: Pick<FxTable, "date" | "provider" | "isFallback">;
}
