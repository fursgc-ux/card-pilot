// 抽取校验：模型从用户话里抽出的金额，必须在用户原话里真的出现过（B27）。
// 起因：用户只说了"officeworks 吧"，模型却抽出了 A$600，这是照搬了提示词示例里"Officeworks 显示器 600"的金额。
// 后面的规则计算、数字核对都很认真，可算的是一笔不存在的消费。所以输入端也要核对，不只核对输出。
// 找不到就当作"不知道金额"，让流程去反问，而不是拿一个编出来的数去算。

import type { Understanding } from "./schema";

// 用户话里说过的所有金额：数字本身，以及带"千 / k""万 / w"时放大后的值（"6 万"算 60000）
export function amountsSaid(text: string): number[] {
  const values: number[] = [];
  for (const match of text.matchAll(
    /(\d[\d,]*(?:\.\d+)?)\s*(千|k|K|万|w|W)?/g,
  )) {
    const n = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    const unit = match[2];
    if (unit === "千" || unit === "k" || unit === "K") values.push(n * 1000);
    else if (unit === "万" || unit === "w" || unit === "W")
      values.push(n * 10000);
    else values.push(n);
  }
  return values;
}

// 用户有没有说在哪付：门店（线下）还是网上（线上）。大额、没说金额的消费，模型不能替用户定（B44）
const CHANNEL_WORDS =
  /网上|线上|官网|网店|网购|网页|外卖|下单|快递|门店|店里|店内|线下|实体店|商场|专柜|柜台|现场|\b(app|online)\b/i;

export function channelSaid(text: string): boolean {
  return CHANNEL_WORDS.test(text);
}

const squash = (text: string) => text.toLowerCase().replace(/[\s'’.-]/g, "");

// 模型填的商户名是不是用户自己说出来的（B53）。不是的话，模型对这家商户的判断不能用：
// 用户只问"iPhone 17 Pro 刷哪张"，模型自己补的"Apple 官网"不算用户点名
export function merchantSaid(
  merchant: string | undefined,
  text: string,
): boolean {
  const name = squash(merchant ?? "");
  return name.length >= 2 && squash(text).includes(name);
}

// 金额不在原话里就清空。目前不认中文数字（"五十八"），这种情况会去反问，宁可多问一句也不乱算
export function groundAmount(
  understanding: Understanding,
  said: string,
): Understanding {
  const amount = understanding.amount;
  if (amount === null) return understanding;
  const found = amountsSaid(said).some(
    (value) => Math.abs(value - amount) < 1e-6,
  );
  return found
    ? understanding
    : { ...understanding, amount: null, currency: null };
}
