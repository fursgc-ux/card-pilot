// 金额统一用"最小货币单位的整数 + 币种"表示，避免小数计算误差。
// 例：{ amount: 5800, currency: "AUD" } 表示 58.00 澳元。

export type Currency = "AUD" | "CNY" | "USD";

export interface Money {
  amount: number;
  currency: Currency;
}

const SYMBOLS: Record<Currency, string> = {
  AUD: "A$",
  CNY: "¥",
  USD: "US$",
};

export function formatMoney(money: Money): string {
  const value = money.amount / 100;
  const text = value.toLocaleString("zh-CN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${SYMBOLS[money.currency]}${text}`;
}
