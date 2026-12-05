// 银行消费短信的解析（M4 第 3 小步，PRD F3）。格式调研见 docs/调研-银行短信格式.md。
//
// 项目主人定（2026-12-05）：
// - 短信原文由快捷指令发到服务器解析；服务器读完就丢掉原文，只存卡尾号、金额、商户；
// - 已知的三家（建行、工行、中行）用规则读；规则认不出的，交给 DeepSeek 兜底，模型读出的结果再用代码核对一遍。
//
// 进来的短信先过三道：
// 1. 验证码短信：一律不处理，不解析、不交给模型、不存、不记日志（快捷指令在手机上已经过滤过，这里再拦一道）；
// 2. 像卡号的长串数字：整条不收；
// 3. "可用额度"这类财务敏感信息：读之前就从正文里删掉，后面的规则和模型都看不到。

import { amountsSaid } from "../understand/ground";
import { screenInput } from "../understand/guard";
import { CURRENCIES, minorPerMajor, type Currency, type Money } from "../money";

export type SmsKind = "purchase" | "refund" | "preauth" | "cashback";

export interface ParsedSms {
  bank: string; // 银行全称，从短信末尾的【某某银行】认
  tail: string; // 卡尾号（4 位）
  merchant: string | null;
  amount: Money;
  kind: SmsKind;
  byModel: boolean;
}

const OTP = /验证码|校验码|动态码|动态密码|一次性密码|\bOTP\b/i;

export function isOtp(text: string): boolean {
  return OTP.test(text);
}

// 删掉"当前可用额度xxxxx元"这类句子：不保存、不交给模型
export function stripSensitive(text: string): string {
  return text
    .replace(/[，,]?\s*(?:当前)?可用(?:额度|余额)[^，,。【]*[，,。]?/g, "，")
    .replace(/，+(?=。|【|$)/g, "")
    .trim();
}

const BANKS: Record<string, string> = {
  建设银行: "建设银行",
  中国建设银行: "建设银行",
  工商银行: "工商银行",
  中国工商银行: "工商银行",
  中国银行: "中国银行",
};

export function bankOf(text: string): string | null {
  const tag = text.match(/【([^】]{2,10})】/)?.[1];
  return tag ? (BANKS[tag] ?? null) : null;
}

// 币种的几种写法：建行写"澳元"，工行写"澳大利亚元"，中行写"AUD"
const CURRENCY_WORDS: [RegExp, Currency][] = [
  [/澳大利亚元|澳元|AUD/, "AUD"],
  [/新西兰元|纽币|NZD/, "NZD"],
  [/美元|USD/, "USD"],
  [/港币|港元|HKD/, "HKD"],
  [/日元|JPY/, "JPY"],
  [/英镑|GBP/, "GBP"],
  [/欧元|EUR/, "EUR"],
  [/人民币|CNY|RMB/, "CNY"],
];
const CURRENCY_TEXT =
  "澳大利亚元|澳元|新西兰元|纽币|美元|港币|港元|日元|英镑|欧元|人民币";

function currencyOf(word: string): Currency | null {
  return CURRENCY_WORDS.find(([pattern]) => pattern.test(word))?.[1] ?? null;
}

function money(value: string, currency: Currency | null): Money | null {
  const n = Number(value.replace(/,/g, ""));
  if (!currency || !Number.isFinite(n) || n <= 0) return null;
  return { amount: Math.round(n * minorPerMajor(currency)), currency };
}

const kindOf = (word: string): SmsKind =>
  /返利|返现/.test(word)
    ? "cashback"
    : /退款|退货/.test(word)
      ? "refund"
      : /预授权/.test(word)
        ? "preauth"
        : "purchase";

const cleanMerchant = (m: string | undefined) => {
  const name = m?.trim();
  return name ? name.slice(0, 80) : null;
};

// 建行：【建设银行】您尾号2046的龙卡信用卡11月10日07:52在WOOLWORTHS/…AU消费/预付款7.40澳元，…
const CCB = new RegExp(
  `您尾号(\\d{4})的.{0,12}?信用卡\\d{1,2}月\\d{1,2}日\\d{1,2}:\\d{2}在(.+?)(消费/预付款|消费|预授权|退款|退货)([\\d,]+(?:\\.\\d+)?)(${CURRENCY_TEXT})`,
);
// 工行：您尾号7731信用卡11月24日16:39POS支出(消费COLES 0123 STH MELBOUR)25.30澳大利亚元。【工商银行】
//       您尾号7731信用卡11月25日16:03收入（消费返利）1.70澳大利亚元。【工商银行】
const ICBC = new RegExp(
  `您尾号(\\d{4})信用卡\\d{1,2}月\\d{1,2}日\\d{1,2}:\\d{2}(?:POS|网上)?(支出|收入)[（(](.*?)[)）]([\\d,]+(?:\\.\\d+)?)(${CURRENCY_TEXT})`,
);
// 中行：您的信用卡5520VISA Apple Pay于2026年11月07日，在ALDI S消费AUD18.20元。【中国银行】
//       您的信用卡5520VISA Apple Pay于2026年11月08日myki t预授权AUD2.80元，以最终入账为准【中国银行】
const BOC =
  /您的信用卡(\d{4})(?:VISA|MASTERCARD|万事达|银联)?\s*(?:Apple Pay)?于\d{4}年\d{1,2}月\d{1,2}日[，,]?(?:在)?(.+?)(消费|预授权|退款|退货)([A-Z]{3})([\d,]+(?:\.\d+)?)元/i;

export function parseByRules(text: string): ParsedSms | null {
  const bank = bankOf(text);
  if (bank === "建设银行") {
    const m = text.match(CCB);
    const amount = m && money(m[4], currencyOf(m[5]));
    if (m && amount)
      return {
        bank,
        tail: m[1],
        merchant: cleanMerchant(m[2]),
        amount,
        kind: kindOf(m[3]),
        byModel: false,
      };
  }
  if (bank === "工商银行") {
    const m = text.match(ICBC);
    const amount = m && money(m[4], currencyOf(m[5]));
    if (m && amount) {
      const inner = m[3];
      const kind: SmsKind =
        m[2] === "收入" && !/退款|退货/.test(inner)
          ? "cashback"
          : kindOf(inner);
      return {
        bank,
        tail: m[1],
        merchant:
          kind === "cashback"
            ? null
            : cleanMerchant(inner.replace(/^(消费|预授权|退款|退货)/, "")),
        amount,
        kind,
        byModel: false,
      };
    }
  }
  if (bank === "中国银行") {
    const m = text.match(BOC);
    const amount = m && money(m[5], currencyOf(m[4]));
    if (m && amount)
      return {
        bank,
        tail: m[1],
        merchant: cleanMerchant(m[2]),
        amount,
        kind: kindOf(m[3]),
        byModel: false,
      };
  }
  return null;
}

// ===== 规则认不出时：交给模型读，读出来的再用代码核对 =====

// 模型交回的格式（由 sms-model.ts 用结构化输出拿到）
export interface ModelReading {
  isTransaction: boolean;
  tail: string | null;
  merchant: string | null;
  amount: number | null;
  currency: string | null;
  kind: SmsKind | null;
}

export type SmsReader = (text: string) => Promise<ModelReading | null>;

// 值得交给模型的：有【银行】落款、像一笔交易，而且不太长。别的消息不发出去
export function worthReading(text: string): boolean {
  return (
    bankOf(text) !== null &&
    /消费|支出|预授权|退款|退货|收入|交易/.test(text) &&
    text.length <= 300
  );
}

// 模型读出来的每一项都要在短信原文里找得到：尾号、金额、币种、商户。找不到就不信（防编造，也防短信里藏指令）
export function checkReading(
  text: string,
  reading: ModelReading | null,
): ParsedSms | null {
  const bank = bankOf(text);
  if (!bank || !reading?.isTransaction || !reading.kind) return null;
  const tail = reading.tail?.trim() ?? "";
  if (!/^\d{4}$/.test(tail) || !text.includes(tail)) return null;
  const value = reading.amount;
  if (
    value === null ||
    !amountsSaid(text).some((n) => Math.abs(n - value) < 1e-6)
  )
    return null;
  const code = String(reading.currency ?? "").toUpperCase();
  if (!(CURRENCIES as readonly string[]).includes(code)) return null;
  const currency = code as Currency;
  const words = CURRENCY_WORDS.find(([, c]) => c === currency)?.[0];
  if (!words || !words.test(text)) return null;
  const amount = money(String(value), currency);
  if (!amount) return null;
  const merchant =
    reading.merchant && text.includes(reading.merchant.trim())
      ? cleanMerchant(reading.merchant)
      : null;
  return { bank, tail, merchant, amount, kind: reading.kind, byModel: true };
}

export type ScreenResult =
  | { ok: true; text: string } // 删掉敏感信息之后的正文
  | { ok: false; reason: "otp" | "card_number" | "empty" };

export function screenSms(raw: string): ScreenResult {
  const text = raw.trim();
  if (!text) return { ok: false, reason: "empty" };
  if (isOtp(text)) return { ok: false, reason: "otp" };
  if (screenInput(text).blocked) return { ok: false, reason: "card_number" };
  return { ok: true, text: stripSensitive(text) };
}
