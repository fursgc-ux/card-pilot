// 金额统一用"最小货币单位的整数 + 币种"表示，避免小数计算误差。
// 例：{ amount: 5800, currency: "AUD" } 表示 58.00 澳元。
// 注意：最小单位因币种而异。澳元、人民币的最小单位是"分"（1 元 = 100）；
// 日元没有小数，最小单位就是 1 日元（{ amount: 1000, currency: "JPY" } 就是 1,000 日元）。

// 支持的币种：留学生常见的境外消费币种，加上人民币（比较用）
export const CURRENCIES = [
  "AUD",
  "CNY",
  "USD",
  "NZD",
  "JPY",
  "GBP",
  "EUR",
  "HKD",
] as const;
export type Currency = (typeof CURRENCIES)[number];

export interface Money {
  amount: number;
  currency: Currency;
}

const INFO: Record<
  Currency,
  { symbol: string; name: string; decimals: number }
> = {
  AUD: { symbol: "A$", name: "澳元", decimals: 2 },
  CNY: { symbol: "¥", name: "人民币", decimals: 2 },
  USD: { symbol: "US$", name: "美元", decimals: 2 },
  NZD: { symbol: "NZ$", name: "纽币", decimals: 2 },
  JPY: { symbol: "JP¥", name: "日元", decimals: 0 },
  GBP: { symbol: "£", name: "英镑", decimals: 2 },
  EUR: { symbol: "€", name: "欧元", decimals: 2 },
  HKD: { symbol: "HK$", name: "港币", decimals: 2 },
};

export function currencyName(currency: Currency): string {
  return INFO[currency].name;
}

// 1 个主单位等于多少最小单位：澳元是 100（分），日元是 1
export function minorPerMajor(currency: Currency): number {
  return 10 ** INFO[currency].decimals;
}

export function formatMoney(money: Money): string {
  const { symbol, decimals } = INFO[money.currency];
  const text = (money.amount / minorPerMajor(money.currency)).toLocaleString(
    "zh-CN",
    {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    },
  );
  return `${symbol}${text}`;
}

// 简短写法：整数金额不显示小数，如 US$1,000；有零头时和 formatMoney 一样
export function formatMoneyShort(money: Money): string {
  const unit = minorPerMajor(money.currency);
  if (money.amount % unit !== 0) return formatMoney(money);
  return `${INFO[money.currency].symbol}${(money.amount / unit).toLocaleString("zh-CN")}`;
}
