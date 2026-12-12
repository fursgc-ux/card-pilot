// 账单和交易记录逐笔对（M5 第 4 小步，PRD F5）。全部由代码算，模型只负责从截图里读出行（read.ts）。
//
// 消费、退款那几行 ↔ 这张卡的交易记录：
//   日期前后 3 天以内（PRD）；金额先比原币（建行人民币入账，下面小字的澳元才是刷的那笔钱），
//   币种一样就要一分不差，只能换算着比的差 3% 以内；先配一分不差的，再配日期近的，一笔只配一次。
// 返现那几行 ↔ 消费：和工行返利短信同一套（lib/transactions/rebate.ts）：同一张卡、返现那天往前 7 天以内。
//   一笔同时算进两个活动时，银行一般每个活动各返一行，所以一笔消费可以配好几行返现，每行对一个活动；
//   也可能合成一行返，那就和预计的总数比。
// 结果四类：一致 / 返现对不上 / 漏记（账单有、记录没有）/ 记录有账单没有（项目主人定：列出来让用户选"等等再看"或"删掉"）。
// "记录有账单没有"只在截图里最早、最晚的日期之间找，而且不含最早那天：截图只拍到一段，最早那天的行可能有一半在上一张。
// 这里只出报告，不改任何记录；用户确认后按报告改记录在 apply.ts（第 5 小步）。

import { daysBetween } from "../dates";
import { convert, type FxTable } from "../fx";
import { formatMoney, type Money } from "../money";
import { unmatchedClaim, waitingClaim } from "../transactions/claims";
import type { TxnCashback } from "../transactions/progress";
import { REBATE_DAYS, rebateFits } from "../transactions/rebate";
import type { Transaction } from "../transactions/types";
import type {
  ReconcileItem,
  ReconcileReport,
  ShortfallKind,
  ShortfallReason,
} from "../types";
import type { CampaignRecord } from "../card-schema";
import { shortfallReasons } from "./reasons";
import type { StatementRow } from "./types";

export const SPEND_DAYS = 3;
export const CASHBACK_DAYS = REBATE_DAYS; // 7 天，和工行返利短信一样
const STRONG: ShortfallKind[] = ["timing", "cap"];
const FX_TOLERANCE = 0.03;

export interface ReconcileInput {
  cardId: string;
  rows: StatementRow[]; // 几张截图合并后的（merge.ts）
  transactions: Transaction[]; // 用户所有的记录
  perTxn: Record<string, TxnCashback>; // 每笔按规则预计返多少（computeProgress）
  campaigns: CampaignRecord[]; // 说明"算在哪个活动"、查返现少了的原因用
  fx: FxTable;
  now: Date;
  unread?: number; // 有几张截图没读出来
}

const cny = (m: Money, fx: FxTable) => convert(m, "CNY", fx).amount;
const yuan = (fen: number): Money => ({ amount: fen, currency: "CNY" });

// 账单上这一行和这笔记录是不是同一笔钱：exact 一分不差，approx 只能换算着比
function spendMatch(row: StatementRow, tx: Transaction, fx: FxTable) {
  const kindOk =
    (row.type === "purchase" && tx.kind === "purchase") ||
    (row.type === "refund" && tx.kind === "refund");
  if (!kindOk) return null;
  const theirs =
    row.original?.currency === tx.amount.currency ? row.original : row.amount;
  if (theirs.currency === tx.amount.currency)
    return theirs.amount === tx.amount.amount ? "exact" : null;
  const a = cny(row.amount, fx);
  const b = cny(tx.amount, fx);
  return Math.abs(a - b) <= Math.max(100, b * FX_TOLERANCE) ? "approx" : null;
}

// 几行返现加起来：币种都一样就照原币加，不一样就都换成人民币
function addUp(list: Money[], fx: FxTable): Money | null {
  if (list.length === 0) return null;
  const currency = list[0].currency;
  if (list.every((m) => m.currency === currency))
    return { amount: list.reduce((s, m) => s + m.amount, 0), currency };
  return yuan(list.reduce((s, m) => s + cny(m, fx), 0));
}

export function reconcileStatement(input: ReconcileInput): ReconcileReport {
  const { cardId, rows, transactions, perTxn, campaigns, fx, now } = input;
  const indexed = rows.map((row, i) => ({ row, i }));
  const spendRows = indexed.filter(
    ({ row }) => row.type === "purchase" || row.type === "refund",
  );
  const cashbackRows = indexed
    .filter(({ row }) => row.type === "cashback")
    .sort((a, b) => a.row.date.localeCompare(b.row.date));
  const otherRows = rows.length - spendRows.length - cashbackRows.length;

  const dates = rows.map((r) => r.date).sort();
  const [first, last] = [dates[0], dates[dates.length - 1]];
  const inRange = (date: string) => !!first && date > first && date <= last;

  // 这张卡的消费和退款。对话里说刷了、还在等银行记录的（48 小时内）也拿来配：账单上有就算对上了；
  // 没配上的不列成"账单上没有"，交易页上也还看不到它们
  const mine = transactions.filter(
    (t) =>
      t.cardId === cardId && (t.kind === "purchase" || t.kind === "refund"),
  );

  // 1. 消费、退款行配记录
  const pairs: { i: number; tx: Transaction; exact: boolean; gap: number }[] =
    [];
  for (const { row, i } of spendRows)
    for (const tx of mine) {
      const gap = Math.abs(daysBetween(tx.localDate, row.date));
      if (gap > SPEND_DAYS) continue;
      const how = spendMatch(row, tx, fx);
      if (how) pairs.push({ i, tx, exact: how === "exact", gap });
    }
  pairs.sort((a, b) => Number(b.exact) - Number(a.exact) || a.gap - b.gap);
  const rowOf = new Map<string, number>(); // 记录 id → 账单第几行
  const usedRows = new Set<number>();
  for (const p of pairs) {
    if (usedRows.has(p.i) || rowOf.has(p.tx.id)) continue;
    usedRows.add(p.i);
    rowOf.set(p.tx.id, p.i);
  }

  // 2. 返现行配消费。候选：账单上对上了的消费，或者日期在截图范围外的（那笔消费的行在更早的账单里）；
  //    在范围里却没对上的记录不算，它自己就是"记录有账单没有"
  const open = new Map<string, { key: string; amount: Money }[]>(); // 每笔还没配上返现的活动
  for (const tx of mine)
    open.set(tx.id, [...(perTxn[tx.id]?.expectedLines ?? [])]);
  const got = new Map<string, Money[]>(); // 每笔配上的返现行
  const strayCashback: StatementRow[] = [];
  for (const { row } of cashbackRows) {
    const candidates = mine.filter((tx) => {
      if (tx.kind !== "purchase") return false;
      if (!rowOf.has(tx.id) && inRange(tx.localDate)) return false;
      const days = daysBetween(tx.localDate, row.date);
      return days >= 0 && days <= CASHBACK_DAYS;
    });
    const fresh = candidates.filter((tx) => !got.has(tx.id));
    const gapTo = (m: Money) => Math.abs(cny(m, fx) - cny(row.amount, fx));
    // 先看能不能对上某一笔里的某一个活动；差得最少的，一样少就挑日期近的
    let best: { tx: Transaction; line: number; gap: number } | null = null;
    for (const tx of candidates)
      for (const [n, line] of open.get(tx.id)!.entries()) {
        if (!rebateFits(line.amount, row.amount, fx)) continue;
        const gap = gapTo(line.amount);
        if (
          !best ||
          gap < best.gap ||
          (gap === best.gap && tx.localDate > best.tx.localDate)
        )
          best = { tx, line: n, gap };
      }
    let target: Transaction | null = null;
    if (best) {
      open.get(best.tx.id)!.splice(best.line, 1);
      target = best.tx;
    } else {
      // 再看能不能对上某一笔几个活动合起来的总数（银行合成一行返）
      const whole = fresh.find(
        (tx) =>
          (open.get(tx.id)!.length > 1 &&
            rebateFits(perTxn[tx.id]?.expected, row.amount, fx)) ||
          (tx.rebate &&
            tx.rebate.amount.amount === row.amount.amount &&
            tx.rebate.amount.currency === row.amount.currency),
      );
      // 都对不上：只有一笔候选就配给它（算对不上），有好几笔不猜
      target = whole ?? (fresh.length === 1 ? fresh[0] : null);
      if (target) open.set(target.id, []);
    }
    if (target) got.set(target.id, [...(got.get(target.id) ?? []), row.amount]);
    else strayCashback.push(row);
  }

  // 3. 出报告
  // 账单上有、记录里没有的消费：查"额度是不是被它们占了"用
  const unrecorded = spendRows
    .filter(({ i }) => !usedRows.has(i))
    .map(({ row }) => row);
  const titleOf = (key: string) =>
    campaigns.find((c) => c.id === key.split(":")[0])?.title ?? key;
  const items: ReconcileItem[] = [];
  let expectedSum = 0;
  let actualSum = 0;

  for (const tx of mine) {
    const i = rowOf.get(tx.id);
    const rowsGot = got.get(tx.id) ?? [];
    const base = {
      id: `tx:${tx.id}`,
      txId: tx.id,
      date: tx.localDate,
      merchant: tx.merchant,
      spend: tx.amount,
    };
    if (i === undefined && rowsGot.length === 0) {
      if (!inRange(tx.localDate) || waitingClaim(tx, now)) continue;
      items.push({
        ...base,
        expectedCashback: null,
        actualCashback: null,
        result: "record_only",
        note: unmatchedClaim(tx, now)
          ? "这是对话里说刷了、一直没等到银行记录的那笔，账单上也没有，多半是记错了。"
          : "账单上没看到这笔。可能还没入账（刚刷的要等一两天），也可能记重了或记错了卡。",
      });
      continue;
    }
    if (tx.kind === "refund") {
      items.push({
        ...base,
        expectedCashback: null,
        actualCashback: null,
        result: "match",
        note: "退款对上了",
      });
      continue;
    }
    const info = perTxn[tx.id];
    const expected =
      info?.expected && info.expected.amount > 0 ? info.expected : null;
    // 账单上没拍到返现，但工行返利短信已经告诉过返了多少，就用短信的
    const actual = addUp(rowsGot, fx) ?? tx.rebate?.amount ?? null;
    const left = rowsGot.length > 0 ? (open.get(tx.id) ?? []) : [];
    let result: ReconcileItem["result"] = "match";
    let note: string;
    let reasons: ShortfallReason[] | undefined;
    let missing: { key: string; amount: Money }[] = [];
    let scope: string[] = [];
    if (expected && actual && rebateFits(expected, actual, fx))
      note = "返现到账，和预计一致";
    else if (expected && (!actual || cny(actual, fx) < expected.amount)) {
      // 返少了：没到、只到了一部分、或者金额少了。代码查可能的原因（reasons.ts）
      result = "mismatch";
      missing = left.length > 0 ? left : (info?.expectedLines ?? []);
      // 选"不在活动范围"能排除的：还差的活动里，按商户类别或点名商户认的（"境外笔笔 1%"这种不限商户的，排除了也没道理）
      scope = missing
        .map((l) => l.key.split(":")[0])
        .filter((id) => {
          const c = campaigns.find((x) => x.id === id);
          return c && c.merchants.include !== "不限";
        });
      reasons = shortfallReasons({
        tx,
        missing,
        campaigns,
        transactions,
        perTxn,
        unrecorded,
        lastDate: last,
        fx,
      });
      const head = !actual
        ? "账单上还没看到这笔的返现。"
        : left.length > 0
          ? `已返 ${formatMoney(actual)}，${left.map((l) => titleOf(l.key)).join("、")}的 ${formatMoney(
              addUp(
                left.map((l) => l.amount),
                fx,
              )!,
            )} 还没看到。`
          : `已返 ${formatMoney(actual)}，预计 ${formatMoney(expected)}，少了约 ${formatMoney(yuan(expected.amount - cny(actual, fx)))}。`;
      note =
        head +
        (reasons.length === 0
          ? "查不出是额度、到账期还是报名的事；可以等下次账单再看，一直不到就可能是银行没把这家算进活动范围。"
          : // 只有到账期、额度这两种有实打实的依据，才说"最可能"；资金池、报名、类别只是"可能"
            `${STRONG.includes(reasons[0].kind) ? "最可能" : "可能是"}：${reasons[0].text}。` +
            (reasons[1] ? `也可能：${reasons[1].text}。` : ""));
    } else if (expected && actual) {
      result = "mismatch";
      const diff = cny(actual, fx) - expected.amount;
      note = `已返 ${formatMoney(actual)}，预计 ${formatMoney(expected)}，多了约 ${formatMoney(yuan(diff))}，可能是规则少算了。`;
    } else if (actual) {
      result = "mismatch";
      note = `预计这笔没有返现，账单上却返了 ${formatMoney(actual)}，可能是规则漏算了。`;
    } else note = "这笔没有返现";
    if (expected) expectedSum += expected.amount;
    if (actual) actualSum += cny(actual, fx);
    items.push({
      ...base,
      expectedCashback: expected,
      actualCashback: actual,
      result,
      note:
        (i === undefined
          ? "这笔消费在更早的账单里，返现在这几张截图里。"
          : "") + note,
      // 选"不在活动范围"时说的是哪几个活动；没有能排除的就写这笔算进的活动
      ...(scope.length || info?.counted?.length
        ? {
            campaignTitle: (scope.length ? scope : info!.counted!)
              .map(titleOf)
              .join("、"),
          }
        : {}),
      ...(reasons ? { reasons, missingLines: missing } : {}),
      ...(scope.length ? { scopeCampaignIds: [...new Set(scope)] } : {}),
    });
  }

  for (const { row, i } of spendRows) {
    if (usedRows.has(i)) continue;
    items.push({
      id: `row:${i}`,
      date: row.date,
      merchant: row.description,
      spend: row.original ?? row.amount,
      expectedCashback: null,
      actualCashback: null,
      result: "missing_record",
      rowKind: row.type === "refund" ? "refund" : "purchase",
      note:
        row.type === "refund"
          ? "账单里有一笔退款，交易记录里没有。"
          : "账单里有，交易记录里没有。可能刷卡时快捷指令没运行，或者是网上直接扣款、没经过 Apple Pay。",
    });
  }

  const extras: string[] = [];
  for (const row of strayCashback)
    extras.push(
      `${row.date} 有一笔返现 ${formatMoney(row.amount)}，没找到对应的消费，可能是更早那笔的`,
    );
  if (otherRows > 0)
    extras.push(`还款、手续费这类 ${otherRows} 行不用核对，没算进来`);
  if (input.unread)
    extras.push(`有 ${input.unread} 张截图没读出来，可以重新截一张再试`);

  items.sort((a, b) => b.date.localeCompare(a.date));
  return {
    cardId,
    period: !first ? "" : first === last ? first : `${first} 到 ${last}`,
    items,
    totals: { expected: yuan(expectedSum), actual: yuan(actualSum) },
    ...(extras.length ? { extras } : {}),
  };
}
