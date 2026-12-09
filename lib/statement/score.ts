// 截图识别评测怎么打分（M5 第 3 小步）。
// 项目主人定的过线标准：金额和类型必须全对——一张截图上每一行的金额（含币种）和类型（消费、返现……）都读对，
// 不漏行、不多行，这张才算过；日期、描述读错是小错，单独统计，不影响过线。
// 配对：先找金额、类型、日期都一样的；再放宽到金额和类型一样（日期错了）；再放宽到金额一样（类型错了）；
// 最后找日期和描述一样的（金额错了）。剩下的标准答案算漏读，剩下的模型结果算多读。

import type { Money } from "../money";
import type { StatementRow } from "./types";

export interface RowScore {
  truth: StatementRow;
  got: StatementRow | null;
  amountOk: boolean;
  typeOk: boolean;
  dateOk: boolean;
  descOk: boolean;
  originalOk: boolean | null; // 标准答案没有原币的，不算这一项
}

export interface ScreenScore {
  rows: RowScore[];
  missing: number; // 标准答案里有、模型没读出来
  extra: StatementRow[]; // 模型多读的（比如把应还款额、截了一半的行当成交易）
  pass: boolean; // 金额和类型全对、不漏不多
}

const sameMoney = (a: Money | undefined, b: Money | undefined) =>
  !!a && !!b && a.amount === b.amount && a.currency === b.currency;

// 描述比较时不管大小写、空格和末尾的省略号。省略号有几种写法：截图字体把"…"画成三个居中的点，
// 模型照着读成"⋯"（2026-12-09 评测），都算一样
export const normalizeDescription = (s: string) =>
  s
    .toUpperCase()
    .replace(/(…|⋯|\.\.\.)$/, "")
    .replace(/\s+/g, "");

export function scoreScreen(
  truth: StatementRow[],
  got: StatementRow[],
): ScreenScore {
  const used = new Set<number>();
  const matched = new Map<number, number>(); // 标准答案第几行 → 模型第几行
  const passes: ((t: StatementRow, g: StatementRow) => boolean)[] = [
    (t, g) =>
      sameMoney(t.amount, g.amount) && t.type === g.type && t.date === g.date,
    (t, g) => sameMoney(t.amount, g.amount) && t.type === g.type,
    (t, g) => sameMoney(t.amount, g.amount),
    (t, g) =>
      t.date === g.date &&
      normalizeDescription(t.description) ===
        normalizeDescription(g.description),
  ];
  for (const fits of passes)
    truth.forEach((t, ti) => {
      if (matched.has(ti)) return;
      const gi = got.findIndex((g, i) => !used.has(i) && fits(t, g));
      if (gi >= 0) {
        used.add(gi);
        matched.set(ti, gi);
      }
    });

  const rows: RowScore[] = truth.map((t, ti) => {
    const gi = matched.get(ti);
    const g = gi === undefined ? null : got[gi];
    return {
      truth: t,
      got: g,
      amountOk: !!g && sameMoney(t.amount, g.amount),
      typeOk: !!g && t.type === g.type,
      dateOk: !!g && t.date === g.date,
      descOk:
        !!g &&
        normalizeDescription(t.description) ===
          normalizeDescription(g.description),
      originalOk: t.original ? !!g && sameMoney(t.original, g.original) : null,
    };
  });
  const missing = rows.filter((r) => !r.got).length;
  const extra = got.filter((_, i) => !used.has(i));
  return {
    rows,
    missing,
    extra,
    pass:
      missing === 0 &&
      extra.length === 0 &&
      rows.every((r) => r.amountOk && r.typeOk),
  };
}

export interface Summary {
  screens: number;
  passed: number; // 金额和类型全对的截图张数（过线要全部通过）
  rows: number;
  amountTypeOk: number; // 金额和类型都对的行
  missing: number;
  extra: number;
  dateOk: number;
  descOk: number;
  originalOk: number;
  originalTotal: number;
}

export function summarize(scores: ScreenScore[]): Summary {
  const all = scores.flatMap((s) => s.rows);
  const withOriginal = all.filter((r) => r.originalOk !== null);
  return {
    screens: scores.length,
    passed: scores.filter((s) => s.pass).length,
    rows: all.length,
    amountTypeOk: all.filter((r) => r.amountOk && r.typeOk).length,
    missing: scores.reduce((n, s) => n + s.missing, 0),
    extra: scores.reduce((n, s) => n + s.extra.length, 0),
    dateOk: all.filter((r) => r.dateOk).length,
    descOk: all.filter((r) => r.descOk).length,
    originalOk: withOriginal.filter((r) => r.originalOk).length,
    originalTotal: withOriginal.length,
  };
}
