// 把快捷指令传来的原始字段换成统一格式：金额、本地日期和时间。全部用代码，不交给模型。
// 快捷指令里的金额是钱包显示的样子，带货币符号，写法跟着手机的语言和地区变（"A$58.00""$58.00""58.00 AUD"）。

import { CURRENCIES, minorPerMajor, type Currency, type Money } from "../money";

// 货币符号和写法 → 币种。长的写在前面，先匹配（"NZ$"要先于"$"）
const SYMBOLS: [RegExp, Currency][] = [
  [/A\$|AU\$|AUD|澳元|澳币/i, "AUD"],
  [/NZ\$|NZD|纽币|新西兰元/i, "NZD"],
  [/US\$|USD|美元/i, "USD"],
  [/HK\$|HKD|港币|港元/i, "HKD"],
  [/JP¥|JPY|日元|円/i, "JPY"],
  [/CN¥|RMB|CNY|人民币/i, "CNY"],
  [/€|EUR|欧元/i, "EUR"],
  [/£|GBP|英镑/i, "GBP"],
];

// 只写"$"或"¥"、没说是哪国的：按用户所在地的币种算（第一版用户在澳洲，"$"就是澳元）。
// "¥"在日本是日元、在国内是人民币，境外消费里更常见的是日元，但不确定，所以不猜，交回认不出
const BARE_DOLLAR: Currency = "AUD";

export function parseAmount(
  raw: unknown,
  currencyHint?: unknown,
): Money | null {
  const text =
    typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw : "";
  if (!text.trim()) return null;

  let currency: Currency | null = null;
  const hint =
    typeof currencyHint === "string" ? currencyHint.trim().toUpperCase() : "";
  if ((CURRENCIES as readonly string[]).includes(hint))
    currency = hint as Currency;
  for (const [pattern, code] of SYMBOLS)
    if (!currency && pattern.test(text)) currency = code;
  if (!currency && /\$/.test(text)) currency = BARE_DOLLAR;
  if (!currency && typeof raw === "number") currency = BARE_DOLLAR;
  if (!currency) return null;

  // 数字部分：去掉千分位。"58,00" 这种逗号当小数点的写法（欧洲地区设置）也认
  const digits = text.replace(/[^\d.,-]/g, "");
  let normalized = digits;
  if (/^\d+,\d{1,2}$/.test(digits)) normalized = digits.replace(",", ".");
  else normalized = digits.replace(/,/g, "");
  const value = Number(normalized);
  if (!Number.isFinite(value) || value === 0) return null;

  // 退款在钱包里是负数；这里只管金额大小，退款由调用方单独判断
  const minor = Math.round(Math.abs(value) * minorPerMajor(currency));
  return { amount: minor, currency };
}

// 快捷指令传来的时间（ISO 8601，带手机时区，如 2026-12-05T19:52:10+11:00）→ 手机本地的日期和时间。
// 去重按"手机本地日期"匹配（PRD F3），所以直接取字符串里的日期，不换算成服务器时区。
// 没带时区（或是 UTC 的 Z）就换不出手机本地日期，用墨尔本时间代替
export function localDateTime(
  raw: unknown,
  now: Date = new Date(),
): { date: string; time: string | null } {
  const text = typeof raw === "string" ? raw.trim() : "";
  const m = text.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?([+-]\d{2}:?\d{2})$/,
  );
  if (m) return { date: m[1], time: m[2] };
  const parsed = text ? new Date(text) : now;
  const at = Number.isNaN(parsed.getTime()) ? now : parsed;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Melbourne",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`,
  };
}
