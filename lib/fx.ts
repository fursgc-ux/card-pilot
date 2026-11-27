// 汇率：只用来"估算"，不是银行实际入账用的汇率。
// 卡组织（Visa / 万事达）入账时用自己的汇率，和央行参考汇率通常差得很小，
// 对"哪张卡更划算"的判断影响不大，所以界面上一律标"估算"（精度按业务需要来定）。
//
// 数据来源：Frankfurter 免费接口（欧洲央行每日参考汇率，不需要密钥），按天取一次。
// 取不到时用 data/fx/fallback.json 里的备用汇率，并在结果里标出来。

import { z } from "zod";
import fallbackJson from "@/data/fx/fallback.json";
import { CURRENCIES, minorPerMajor, type Currency, type Money } from "./money";

export interface FxTable {
  date: string; // 这组汇率是哪一天的
  base: Currency;
  rates: Record<Currency, number>; // 1 单位 base 能换多少该币种
  provider: string; // 来源说明，显示给用户看
  isFallback: boolean; // 是不是备用汇率
}

const ratesSchema = z.record(z.enum(CURRENCIES), z.number().positive());
const fxTableSchema = z.object({
  date: z.iso.date(),
  base: z.enum(CURRENCIES),
  rates: ratesSchema,
  provider: z.string(),
});

export const fallbackFx: FxTable = {
  ...fxTableSchema.parse(fallbackJson),
  isFallback: true,
};

// 换算金额。先把最小单位换回主单位（澳元的分 ÷ 100，日元 ÷ 1），换算后再换成目标币种的最小单位，四舍五入
export function convert(money: Money, to: Currency, fx: FxTable): Money {
  if (money.currency === to) return money;
  const major = money.amount / minorPerMajor(money.currency);
  const target = (major / fx.rates[money.currency]) * fx.rates[to];
  return { amount: Math.round(target * minorPerMajor(to)), currency: to };
}

// 1 单位 from 换多少 to，用在说明文字里，如"1 澳元 ≈ 4.58 元"
export function rateOf(from: Currency, to: Currency, fx: FxTable): number {
  return fx.rates[to] / fx.rates[from];
}

// ===== 从接口取汇率 =====

// Frankfurter v1 接口的返回格式：{ amount, base, date, rates: { CNY: 4.58, USD: 0.686, ... } }
const QUOTES = CURRENCIES.filter((c) => c !== "AUD");
const frankfurterSchema = z.object({
  base: z.literal("AUD"),
  date: z.iso.date(),
  rates: z.record(z.enum(QUOTES), z.number().positive()),
});

// date 是"演示日期"或"今天"。今天和未来的日期取最新汇率；过去的日期取当天的历史汇率，
// 这样设了演示日期时，结果每次都一样。
// fetchImpl 可以替换，方便在测试里模拟"接口挂了"。
export async function fetchFxRates(
  date: string,
  realToday: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FxTable> {
  const path = date < realToday ? date : "latest";
  const url = `https://api.frankfurter.dev/v1/${path}?base=AUD&symbols=${QUOTES.join(",")}`;
  try {
    const response = await fetchImpl(url, {
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return fallbackFx;
    const data = frankfurterSchema.parse(await response.json());
    return {
      date: data.date,
      base: "AUD",
      rates: { AUD: 1, ...data.rates },
      provider: "欧洲央行参考汇率",
      isFallback: false,
    };
  } catch {
    // 网络不通、超时、格式变了，都退回备用汇率，推荐照常出，只是标明用的是备用汇率
    return fallbackFx;
  }
}
