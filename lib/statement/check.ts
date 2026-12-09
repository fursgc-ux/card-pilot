// 模型从截图里读出的每一行，进系统之前由代码再查一遍（M5 第 3 小步）。
// 模型只负责"读"；格式不对的、像卡号的、金额说不通的，整行扔掉，不猜着改。
// 和短信那边一样：大模型理解，代码把关（CLAUDE.md 第 4 节）。

import { z } from "zod";
import { CURRENCIES, minorPerMajor, type Currency, type Money } from "../money";
import { ROW_TYPES, type StatementRow } from "./types";

// 交给模型的输出格式：只有这几个字段，别的（姓名、额度、应还款额）没有地方写
export const rowSchema = z.object({
  date: z
    .string()
    .describe(
      "这一行的日期，写成 YYYY-MM-DD。截图上只写了月和日的，年份看截图上的年份（表头或分组标题）",
    ),
  description: z
    .string()
    .describe(
      "这一行的商户或说明，照截图原样抄，不翻译、不补全；被截断的就抄截断后的样子",
    ),
  amount: z
    .number()
    .describe("这一行的入账金额，去掉正负号、货币符号和千分位逗号，只写数字"),
  currency: z
    .string()
    .describe(
      "入账币种代码，如 CNY、AUD、USD。¥ 是 CNY；金额旁边没写币种的，看页面上选中的币种（选中「澳元」就是 AUD）",
    ),
  originalAmount: z
    .number()
    .nullable()
    .describe(
      "同一行另外小字写的原币金额（比如人民币金额下面的 AUD 7.40），没有就是 null",
    ),
  originalCurrency: z
    .string()
    .nullable()
    .describe("原币币种代码，没有就是 null"),
  type: z
    .enum(["purchase", "cashback", "refund", "repayment", "other"])
    .describe(
      "消费是 purchase；返现、返利、Rebate 是 cashback；退款、退货是 refund；还款是 repayment；手续费、年费、利息、短信费是 other",
    ),
});

export const readingSchema = z.object({
  rows: z
    .array(rowSchema)
    .describe(
      "截图里每一笔交易，从上到下；被屏幕边缘截断、金额看不全的那一行不要",
    ),
});

export type RawRow = z.infer<typeof rowSchema>;

const MAX_DESCRIPTION = 120;
const MAX_MAJOR = 10_000_000; // 一行超过一千万的，当成读错了
const LONG_DIGITS = /\d{12,}/; // 连着 12 位以上的数字：可能是卡号，整行不要（红线：不收集完整卡号）

const ALIASES: Record<string, Currency> = {
  RMB: "CNY",
  "¥": "CNY",
  A$: "AUD",
  AU$: "AUD",
};

function currencyOf(code: string | null): Currency | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  const known = (CURRENCIES as readonly string[]).includes(upper)
    ? (upper as Currency)
    : ALIASES[upper];
  return known ?? null;
}

// 金额：正数、不超过一千万、小数位不超过这个币种的最小单位（日元没有小数）
function moneyOf(value: number | null, code: string | null): Money | null {
  const currency = currencyOf(code);
  if (value === null || !currency || !Number.isFinite(value)) return null;
  const major = Math.abs(value);
  if (major <= 0 || major > MAX_MAJOR) return null;
  const minor = major * minorPerMajor(currency);
  const rounded = Math.round(minor);
  if (Math.abs(minor - rounded) > 1e-6) return null;
  return { amount: rounded, currency };
}

function validDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const time = Date.parse(`${date}T00:00:00Z`);
  return (
    Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date
  );
}

export function checkRows(raw: RawRow[]): {
  rows: StatementRow[];
  dropped: number;
} {
  const rows: StatementRow[] = [];
  let dropped = 0;
  for (const r of raw) {
    const description = r.description.trim().replace(/\s+/g, " ");
    const amount = moneyOf(r.amount, r.currency);
    const ok =
      validDate(r.date) &&
      description.length > 0 &&
      description.length <= MAX_DESCRIPTION &&
      !LONG_DIGITS.test(description.replace(/[\s-]/g, "")) &&
      amount !== null &&
      ROW_TYPES.includes(r.type);
    if (!ok) {
      dropped++;
      continue;
    }
    const original = moneyOf(r.originalAmount, r.originalCurrency);
    rows.push({
      date: r.date,
      description,
      amount: amount!,
      ...(original && original.currency !== amount!.currency
        ? { original }
        : {}),
      type: r.type,
    });
  }
  return { rows, dropped };
}
