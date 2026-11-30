// 汇率一天只取一次，同一天的请求共用，省下每次查汇率的时间（最慢要等 3 秒超时）。
// 取失败退回备用汇率时不缓存，下一次请求再试。问答、联网比价、改价格三个接口共用
// （原来写在 app/api/ask/route.ts 里，第 6b 步挪出来）。

import { melbourneToday } from "./dates";
import { fetchFxRates, type FxTable } from "./fx";

let fxCache: { date: string; table: FxTable } | null = null;

export async function fxFor(date: string): Promise<FxTable> {
  if (fxCache?.date === date) return fxCache.table;
  const table = await fetchFxRates(date, melbourneToday());
  if (!table.isFallback) fxCache = { date, table };
  return table;
}
