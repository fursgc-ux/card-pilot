// Mock 阶段首页轮播里的"我的卡"，按项目主人自己的三张卡排列。
// 卡面只参考了真卡的配色，用渐变色自己画，不使用银行、卡组织的真实卡面和标志。
// 尾号是编的：仓库以后会公开，真实尾号不进仓库。
// 数字都是示例，与卡包页、进度页的示例数据保持一致。

import type { Money } from "@/lib/money";

export type CampaignStatus = "active" | "not_enrolled" | "unused";

export interface WalletCard {
  id: string;
  bank: string;
  name: string;
  network: string;
  last4: string;
  kind: "credit" | "debit"; // 储蓄卡当前版本不参与推荐，只做展示示例
  face: {
    background: string; // 卡面背景（CSS 渐变）
    ink: string; // 卡面文字颜色
  };
  savedThisMonth: Money;
  campaign: {
    title: string;
    status: CampaignStatus;
    note: string; // 返现那一行下面的补充说明
  } | null;
}

export const walletCards: WalletCard[] = [
  {
    id: "icbc-travel",
    bank: "中国工商银行",
    name: "环球旅行 Plus 金卡",
    network: "VISA",
    last4: "7731",
    kind: "credit",
    face: {
      background:
        "radial-gradient(120% 90% at 85% -15%, rgba(125,211,252,0.55) 0%, rgba(37,99,235,0.25) 35%, transparent 60%), linear-gradient(160deg, #10204a 0%, #060c22 55%, #010309 100%)",
      ink: "#e9cf8f",
    },
    savedThisMonth: { amount: 0, currency: "CNY" },
    campaign: {
      title: "境外消费 2% 返现",
      status: "not_enrolled",
      note: "本月已刷 A$105.30，因为没报名拿不到返现",
    },
  },
  {
    id: "ccb-study",
    bank: "中国建设银行",
    name: "畅享留学白金卡",
    network: "VISA",
    last4: "2046",
    kind: "credit",
    face: {
      background:
        "radial-gradient(65% 75% at 100% 100%, rgba(125,211,252,0.95) 0%, transparent 70%), radial-gradient(60% 70% at 95% 0%, rgba(251,146,60,0.95) 0%, transparent 70%), linear-gradient(115deg, #1e3a8a 0%, #5b3aa6 45%, #d9467a 78%, #f59e0b 100%)",
      ink: "#ffffff",
    },
    savedThisMonth: { amount: 1363, currency: "CNY" },
    campaign: {
      title: "餐饮商超 5% 返现",
      status: "active",
      note: "本月还剩 ¥86.37 额度",
    },
  },
  {
    id: "cmb-sunflower",
    bank: "招商银行",
    name: "金葵花卡",
    network: "Mastercard",
    last4: "8803",
    kind: "debit",
    face: {
      background:
        "repeating-linear-gradient(90deg, rgba(255,255,255,0.10) 0 1px, transparent 1px 3px), linear-gradient(135deg, #eef0f3 0%, #bfc3ca 45%, #8f949c 100%)",
      ink: "#1f2937",
    },
    savedThisMonth: { amount: 0, currency: "CNY" },
    campaign: null,
  },
];

// 首页打开时放在正中间的卡
export const defaultActiveCardId = "ccb-study";
