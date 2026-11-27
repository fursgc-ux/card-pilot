// Mock 阶段首页轮播里的"我的卡"，按项目主人自己的三张信用卡排列。
// 卡面配色在 card-faces.ts，和卡包页共用。
// 尾号是编的：仓库以后会公开，真实尾号不进仓库。
// 数字都是示例，与卡包页、交易页的示例数据保持一致。

import type { Money } from "@/lib/money";
import { faceOf, type CardFaceStyle } from "./card-faces";

export type CampaignStatus = "active" | "not_enrolled" | "unused";

export interface WalletCard {
  id: string; // 与卡库（cards.ts）里的卡片 id 一致
  bank: string;
  name: string;
  network: string;
  last4: string;
  face: CardFaceStyle;
  savedThisMonth: Money;
  campaign: {
    title: string;
    status: CampaignStatus;
    note: string; // 返现那一行下面的补充说明
  } | null;
}

export const walletCards: WalletCard[] = [
  {
    id: "icbc-travel-visa-gold",
    bank: "中国工商银行",
    name: "环球旅行 Plus 金卡",
    network: "VISA",
    last4: "7731",
    face: faceOf("icbc-travel-visa-gold"),
    savedThisMonth: { amount: 0, currency: "CNY" },
    campaign: {
      title: "境外消费 2% 返现",
      status: "not_enrolled",
      note: "本月已刷 A$105.30，因为没报名拿不到返现",
    },
  },
  {
    id: "ccb-study-visa-platinum",
    bank: "中国建设银行",
    name: "畅享留学白金卡",
    network: "VISA",
    last4: "2046",
    face: faceOf("ccb-study-visa-platinum"),
    savedThisMonth: { amount: 1363, currency: "CNY" },
    campaign: {
      title: "餐饮商超 5% 返现",
      status: "active",
      note: "本月还剩 ¥86.37 额度",
    },
  },
  {
    id: "boc-zhuojun-visa-aud",
    bank: "中国银行",
    name: "卓隽留学卡",
    network: "VISA",
    last4: "5520",
    face: faceOf("boc-zhuojun-visa-aud"),
    savedThisMonth: { amount: 0, currency: "CNY" },
    campaign: {
      title: "境外笔笔返 1%",
      status: "unused",
      note: "这张卡本月还没有消费",
    },
  },
];

// 首页打开时放在正中间的卡
export const defaultActiveCardId = "ccb-study-visa-platinum";
