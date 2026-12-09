// 几张截图合成一份账单（M5 第 4 小步）。账单一屏放不下，用户会往下滑着截好几张，相邻两张常有重叠的几行。
// 规则：日期、金额（连同原币）、类型都一样的行，算同一行；它在任何一张截图里出现了几次，合起来就是几次（取最多的那张）。
// 这样重叠的部分只算一次，而同一天同一家店真刷了两笔一样的钱（同一张截图里出现两次），照样是两笔。
// 不比描述：同一行在两张截图里，模型可能抄得不完全一样（截断的地方、空格），一比描述就会算成两行、多出一笔"漏记"。
// 代价：不同的两家店、同一天、金额一分不差、又刚好分在两张截图里，会被当成一行。这种情况很少见。

import type { StatementRow } from "./types";

const keyOf = (r: StatementRow) =>
  [
    r.date,
    r.amount.currency,
    r.amount.amount,
    r.original ? `${r.original.currency}${r.original.amount}` : "",
    r.type,
  ].join("|");

export function mergeScreens(screens: StatementRow[][]): StatementRow[] {
  const most = new Map<string, number>(); // 每种行在单张截图里最多出现几次
  const first = new Map<string, StatementRow>();
  for (const rows of screens) {
    const here = new Map<string, number>();
    for (const row of rows) {
      const key = keyOf(row);
      here.set(key, (here.get(key) ?? 0) + 1);
      if (!first.has(key)) first.set(key, row);
    }
    for (const [key, n] of here) most.set(key, Math.max(most.get(key) ?? 0, n));
  }
  const merged: StatementRow[] = [];
  for (const [key, n] of most)
    for (let i = 0; i < n; i++) merged.push(first.get(key)!);
  // 按日期从新到旧，和账单一样
  return merged.sort((a, b) => b.date.localeCompare(a.date));
}
