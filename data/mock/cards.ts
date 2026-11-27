// 卡包页的示例用户：卡库本身已经换成 data/cards/ 的真实卡库，这里只剩"这个用户选了哪些卡、报了哪些名"。
// 接数据库之前，这些选择只存在页面内存里，刷新会恢复成这份示例。

// 持有三张卡，顺序与首页轮播一致
export const initialSelectedCardIds = [
  "icbc-travel-visa-gold",
  "ccb-study-visa-platinum",
  "boc-zhuojun-visa-aud",
];

// 建行餐饮商超 5%、中行的笔笔返和线下 3% 已报名；建行教育租房、中行 Apple Pay 等还没报
export const initialEnrolledCampaignIds = [
  "ccb-study-dining-5pct",
  "boc-zhuojun-1pct",
  "boc-visa-offline-3pct",
];

// 自动记账的安装状态（示例）
export const automationStatus = {
  applePay: true,
  sms: false,
};
