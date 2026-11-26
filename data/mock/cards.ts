// Mock 阶段的卡库：卡片名称用于演示，活动内容全部是示例，不代表真实活动。
// 真实卡库之后放在 data/cards/，每条活动都要有来源链接和核实日期。

import type { Campaign, CardProduct } from "@/lib/types";

export const cardLibrary: CardProduct[] = [
  { id: "ccb-study", bank: "建设银行", name: "建行畅享留学白金卡", short: "建行", network: "Visa", currencyType: "多币种" },
  { id: "icbc-travel", bank: "工商银行", name: "工行环球旅行 Plus 金卡", short: "工行", network: "Visa", currencyType: "多币种" },
  { id: "boc-aud", bank: "中国银行", name: "中行卓隽留学卡", short: "中行", network: "Visa", currencyType: "单一外币（澳元）" },
  { id: "abc-mc", bank: "农业银行", name: "农行万事达白金卡", short: "农行", network: "Mastercard", currencyType: "多币种" },
  { id: "pab-visa", bank: "平安银行", name: "平安 Visa 白金卡", short: "平安", network: "Visa", currencyType: "多币种" },
  { id: "cmb-unionpay", bank: "招商银行", name: "招行银联全币种卡", short: "招行", network: "银联", currencyType: "多币种" },
];

// 按 id 找卡；找不到返回 undefined
export function cardById(id: string): CardProduct | undefined {
  return cardLibrary.find((card) => card.id === id);
}

export const campaigns: Campaign[] = [
  {
    id: "ccb-dining",
    cardId: "ccb-study",
    title: "餐饮商超 5% 返现",
    summary: "境外餐饮、超市消费返 5%，每月最多返 ¥100",
    needEnroll: true,
    startDate: "2026-10-01",
    endDate: "2026-12-31",
    sourceType: "官方",
    verifiedAt: "2026-11-20",
  },
  {
    id: "icbc-overseas",
    cardId: "icbc-travel",
    title: "境外消费 2% 返现",
    summary: "境外消费返 2%，每月最多返 ¥300",
    needEnroll: true,
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    sourceType: "官方",
    verifiedAt: "2026-11-18",
  },
  {
    id: "boc-every",
    cardId: "boc-aud",
    title: "境外笔笔返 1%",
    summary: "境外消费每笔返 1%，不设上限",
    needEnroll: false,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    sourceType: "官方",
    verifiedAt: "2026-11-10",
  },
  {
    id: "abc-mc-3",
    cardId: "abc-mc",
    title: "万事达通道境外 3% 返现",
    summary: "每季度最多返 30 美元，名额先到先得",
    needEnroll: true,
    startDate: "2026-10-01",
    endDate: "2026-12-31",
    sourceType: "社区",
    verifiedAt: "2026-11-05",
  },
  {
    id: "pab-visa-1",
    cardId: "pab-visa",
    title: "Visa 通道境外 1% 返现",
    summary: "每月最多返 50 美元，奖池用完即止",
    needEnroll: true,
    startDate: "2026-11-01",
    endDate: "2026-11-30",
    sourceType: "官方",
    verifiedAt: "2026-11-02",
  },
  {
    id: "cmb-up-fx",
    cardId: "cmb-unionpay",
    title: "银联境外免货币转换费",
    summary: "境外刷银联通道免收货币转换费",
    needEnroll: false,
    startDate: "2026-01-01",
    endDate: "2026-12-31",
    sourceType: "官方",
    verifiedAt: "2026-10-28",
  },
];

// 示例用户：持有三张卡，顺序与首页轮播一致；建行的活动已报名，工行的还没报，中行的无需报名
export const initialSelectedCardIds = ["icbc-travel", "ccb-study", "boc-aud"];
export const initialEnrolledCampaignIds = ["ccb-dining"];

// 自动记账的安装状态（示例）
export const automationStatus = {
  applePay: true,
  sms: false,
};
