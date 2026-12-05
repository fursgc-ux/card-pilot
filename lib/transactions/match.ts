// Apple Pay 和银行短信说的是不是同一笔（M4 第 3 小步，PRD F3 去重规则）。
// - 同一张卡、金额相等（不同币种时允许汇率误差）、同一天（手机本地日期）；
// - 同一天同一张卡有几笔金额一样的，按先后顺序配对（先来的先配）；
// - 午夜前后的交易，当天没配上，再看相邻一天；
// - 商户名不参与匹配：三家银行和 Apple Pay 写法都不一样（WW METRO 和 Woolworths）。

import { daysBetween } from "../dates";
import { convert, type FxTable } from "../fx";
import type { Money } from "../money";
import type { Transaction, TransactionKind } from "./types";

const FX_TOLERANCE = 0.03; // 不同币种换算后差 3% 以内算相等（银行入账汇率和参考汇率会有差）
const NEAR_MIDNIGHT = 60; // 离午夜 60 分钟以内，才去相邻一天找

export function sameAmount(a: Money, b: Money, fx: FxTable): boolean {
  if (a.currency === b.currency) return Math.abs(a.amount - b.amount) <= 1;
  const converted = convert(b, a.currency, fx);
  return (
    Math.abs(converted.amount - a.amount) <= Math.abs(a.amount) * FX_TOLERANCE
  );
}

const minutes = (time: string | null) =>
  time ? Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) : null;

const nearMidnight = (time: string | null) => {
  const m = minutes(time);
  return m === null || m < NEAR_MIDNIGHT || m >= 24 * 60 - NEAR_MIDNIGHT;
};

export interface MatchTarget {
  cardId: string | null;
  amount: Money;
  kind: TransactionKind;
  localDate: string;
  localTime: string | null;
}

// 从候选里挑出和 target 是同一笔的那条；没有就交回 null
export function findPartner(
  candidates: Transaction[],
  target: MatchTarget,
  fx: FxTable,
): Transaction | null {
  if (!target.cardId) return null; // 卡都不知道，没法确定是同一笔
  const same = candidates.filter(
    (t) =>
      t.cardId === target.cardId &&
      t.kind === target.kind &&
      sameAmount(t.amount, target.amount, fx),
  );
  const earliest = (list: Transaction[]) =>
    [...list].sort(
      (a, b) =>
        a.localDate.localeCompare(b.localDate) ||
        (minutes(a.localTime) ?? 24 * 60) - (minutes(b.localTime) ?? 24 * 60),
    )[0] ?? null;

  const today = same.filter((t) => t.localDate === target.localDate);
  if (today.length) return earliest(today);
  const nextDoor = same.filter(
    (t) =>
      Math.abs(daysBetween(t.localDate, target.localDate)) === 1 &&
      (nearMidnight(t.localTime) || nearMidnight(target.localTime)),
  );
  return earliest(nextDoor);
}
