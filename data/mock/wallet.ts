// Mock 阶段的"我的卡"：卡面是自绘的渐变色，不使用银行或卡组织的真实卡面和标志。
// 数字都是示例，与卡包页、进度页的示例数据保持一致。

import type { Money } from "@/lib/money";

export type CampaignStatus = "active" | "not_enrolled" | "unused";

export interface WalletCard {
  id: string;
  bank: string;
  name: string;
  network: string;
  last4: string;
  gradient: string; // 卡面颜色（Tailwind 渐变类名）
  savedThisMonth: Money;
  topCampaign: {
    title: string;
    status: CampaignStatus;
    detail: string;
  };
}

export const walletCards: WalletCard[] = [
  {
    id: "ccb-study",
    bank: "中国建设银行",
    name: "畅享留学白金卡",
    network: "VISA",
    last4: "2046",
    gradient: "from-sky-700 via-blue-800 to-indigo-900",
    savedThisMonth: { amount: 1363, currency: "CNY" },
    topCampaign: {
      title: "餐饮商超 5% 返现",
      status: "active",
      detail: "本月还剩 ¥86.37 额度",
    },
  },
  {
    id: "icbc-travel",
    bank: "中国工商银行",
    name: "环球旅行 Plus 金卡",
    network: "VISA",
    last4: "7731",
    gradient: "from-stone-800 via-neutral-900 to-black",
    savedThisMonth: { amount: 0, currency: "CNY" },
    topCampaign: {
      title: "境外消费 2% 返现",
      status: "not_enrolled",
      detail: "本月已刷 A$105.30，因为没报名拿不到返现",
    },
  },
  {
    id: "boc-study",
    bank: "中国银行",
    name: "卓隽留学信用卡",
    network: "VISA",
    last4: "5520",
    gradient: "from-rose-700 via-red-800 to-red-950",
    savedThisMonth: { amount: 0, currency: "CNY" },
    topCampaign: {
      title: "境外消费笔笔返 1%",
      status: "unused",
      detail: "这张卡本月还没有消费",
    },
  },
];
