// Mock 阶段的假数据：只用来验证页面和交互，数字都是示例，不代表真实活动。

import type { Money } from "@/lib/money";
import type { Intent } from "@/lib/types";

// 本月总共已省 = 各卡本月已省之和，在 WalletSection 里计算
// 已报名活动还能拿 = 各已报名活动的剩余额度之和（建行 ¥100 − ¥13.63），口径与交易页一致
export const overview: { expectedCashback: Money } = {
  expectedCashback: { amount: 8637, currency: "CNY" },
};

// 输入框下方的示例问题：用真人会说的话，每种意图各给一个
export const examplePrompts: { text: string; intent: Intent }[] = [
  { text: "我在 Coles 要付 58 澳元，刷哪张卡？", intent: "daily" },
  { text: "我想买 iPhone 17 256G，怎么买最优惠？", intent: "big_purchase" },
];

// 对话页（/chat）的常去商户：点一下填进输入框，接着打金额。
// 现在是固定几家，M4 接上交易记录后按用户常去的排
export const frequentMerchants = [
  "Coles",
  "Woolworths",
  "Myki",
  "JB Hi-Fi",
  "Kmart",
  "Officeworks",
];
