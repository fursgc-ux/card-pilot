// 返利短信自动核对（M5 第 2 小步，PRD F5"短信自动核对（工行）"）。
// 工行每返一笔，就发一条"收入（消费返利）"短信。这里把它配回对应的那笔消费，再和预计返的比一比：
// - 对得上：那笔标"已核对"，返现显示绿色的"已返"；
// - 对不上：照样记在那笔上，显示红色，等用户核对。项目主人定（2026-12-07）：活动进度照规则算，不按实际到账改；
// - 配不上任何一笔：单独记一条"返利到账"。
// 怎么配：同一张卡、到账那天往前 7 天以内、还没配过返利的消费（返现比消费晚几天到，见 docs/调研-银行账单截图.md）。
// 先找和预计对得上的，差得最少的那笔；都对不上时，只有一笔候选就配给它（算"对不上"），有好几笔就不猜，单独记一条。

import { daysBetween } from "../dates";
import { convert, type FxTable } from "../fx";
import { formatMoney, type Money } from "../money";
import { openClaim } from "./claims";
import type { Rebate, Transaction } from "./types";

export const REBATE_DAYS = 7;

// 预计和实际差多少还算"对得上"：都换成人民币比，差 5 分以内，或者差不到预计的 2%。
// 工行返的是消费金额的 2%，预计也是按同一张汇率表换算的，正常只差在分的取整上
const TOLERANCE_FEN = 5;
const TOLERANCE_RATE = 0.02;

const fen = (money: Money | undefined, fx: FxTable) =>
  money ? convert(money, "CNY", fx).amount : 0;

function gap(expected: Money | undefined, actual: Money, fx: FxTable): number {
  return fen(actual, fx) - fen(expected, fx);
}

export function rebateFits(
  expected: Money | undefined,
  actual: Money,
  fx: FxTable,
): boolean {
  const want = fen(expected, fx);
  return (
    Math.abs(gap(expected, actual, fx)) <=
    Math.max(TOLERANCE_FEN, Math.round(want * TOLERANCE_RATE))
  );
}

// 这条返利可能是哪几笔消费的：同一张卡、到账那天往前 7 天以内、还没配过返利
export function rebateCandidates(
  all: Transaction[],
  cardId: string | null,
  localDate: string,
): Transaction[] {
  if (!cardId) return [];
  return all.filter((t) => {
    if (t.kind !== "purchase" || t.cardId !== cardId || t.rebate) return false;
    if (openClaim(t)) return false; // 对话里说的、还没对上的那笔，不知道是不是真的
    const days = daysBetween(t.localDate, localDate);
    return days >= 0 && days <= REBATE_DAYS;
  });
}

export function pickRebateTarget(
  candidates: Transaction[],
  actual: Money,
  expectedOf: (tx: Transaction) => Money | undefined,
  fx: FxTable,
): { tx: Transaction; fits: boolean } | null {
  const fitting = candidates
    .filter((tx) => rebateFits(expectedOf(tx), actual, fx))
    .sort(
      (a, b) =>
        Math.abs(gap(expectedOf(a), actual, fx)) -
          Math.abs(gap(expectedOf(b), actual, fx)) ||
        b.localDate.localeCompare(a.localDate),
    );
  if (fitting.length > 0) return { tx: fitting[0], fits: true };
  if (candidates.length === 1) return { tx: candidates[0], fits: false };
  return null;
}

// 交易页上这笔的返现说明：对得上是绿色"已返"，对不上是红色、说清差多少
export function rebateNote(
  expected: Money | undefined,
  rebate: Rebate,
  fx: FxTable,
): { kind: "received" | "mismatch"; note: string } {
  const got = rebate.amount;
  const shown =
    got.currency === "CNY"
      ? formatMoney(got)
      : `${formatMoney(got)}（约 ${formatMoney(convert(got, "CNY", fx))}）`;
  if (rebateFits(expected, got, fx))
    return { kind: "received", note: `已返 ${shown}，和预计一致` };
  const wanted =
    fen(expected, fx) > 0
      ? `预计 ${formatMoney(convert(expected!, "CNY", fx))}`
      : "预计这笔没有返现";
  const diff = gap(expected, got, fx);
  const by = formatMoney({ amount: Math.abs(diff), currency: "CNY" });
  return {
    kind: "mismatch",
    note: `已返 ${shown}，${wanted}，${diff < 0 ? "少" : "多"}了约 ${by}，可以核对一下原因`,
  };
}
