// Mock 阶段的假数据：只用来验证页面和交互，数字都是示例，不代表真实活动。

import type { Money } from "@/lib/money";
import type { BigPurchaseAnswer, DailyAnswer, Intent } from "@/lib/types";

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

export const mockDailyAnswer: DailyAnswer = {
  kind: "daily",
  merchant: "Coles",
  merchantCategory: "超市",
  spend: { amount: 5800, currency: "AUD" },
  cardId: "ccb-study-visa-platinum",
  card: "建行畅享留学白金卡",
  network: "Visa",
  paymentMethod: "Apple Pay",
  expectedSaving: { amount: 1363, currency: "CNY" },
  savingNote: "餐饮商超 5% 返现",
  quotaLines: ["餐饮商超 5%：这笔之后本期还剩 ¥72.74"],
  notes: ["Coles 属于超市类商户，在活动范围内", "本卡境外消费免货币转换费"],
  fxNote: "按备用汇率估算",
  alternative: {
    cardId: "icbc-travel-visa-gold",
    card: "工行环球旅行 Plus 金卡",
    network: "Visa",
    paymentMethod: "Apple Pay",
    expectedSaving: { amount: 545, currency: "CNY" },
    reason: "境外通用 2% 返现，但本月活动尚未报名",
  },
};

export const mockBigPurchaseAnswer: BigPurchaseAnswer = {
  kind: "big_purchase",
  title: "买 iPhone 17 的省钱方案",
  cardBenefits: [
    {
      title: "工行环球旅行 Plus 金卡 · 境外 2% 返现",
      detail: "适用于这笔消费；付款前需要先在工行 App 报名",
    },
    {
      title: "建行畅享留学白金卡 · 餐饮商超 5%",
      detail: "电子产品不在活动范围内，这笔不适用",
    },
  ],
  externalDeals: [
    {
      title: "教育优惠",
      detail: "部分渠道对在校学生有折扣，需要核实当前政策",
    },
    {
      title: "零售商价格匹配",
      detail: "部分零售商承诺比竞争对手更低的价格，需要核实条款",
    },
  ],
  plan: [
    "先在工行 App 报名境外返现活动",
    "选择有教育优惠或价格匹配的渠道购买",
    "用工行环球旅行 Plus 金卡通过 Apple Pay 付款",
  ],
};
