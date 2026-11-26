// 核对相关的计算：报告里的汇总数字、确认后要更新什么，全部由代码算，不让大模型算。

import { formatMoney, type Money } from "./money";
import type { ReconcileDecision, ReconcileItem, ReconcileReport } from "./types";

function sumCny(values: Money[]): Money {
  return { amount: values.reduce((sum, m) => sum + m.amount, 0), currency: "CNY" };
}

export function needsConfirm(item: ReconcileItem): boolean {
  return item.result !== "match";
}

// 报告顶部的汇总：共几笔、一致几笔、要确认几笔，预计返多少、账单实际返多少
export function summarize(report: ReconcileReport) {
  const { items } = report;
  return {
    total: items.length,
    matched: items.filter((item) => !needsConfirm(item)).length,
    toConfirm: items.filter(needsConfirm).length,
    expected: sumCny(items.flatMap((item) => (item.expectedCashback ? [item.expectedCashback] : []))),
    actual: sumCny(items.map((item) => item.actualCashback)),
  };
}

// 默认选项：漏记的交易默认补进记录；返现对不上的不给默认，必须用户自己选
export function defaultDecisions(report: ReconcileReport): Record<string, ReconcileDecision> {
  const decisions: Record<string, ReconcileDecision> = {};
  for (const item of report.items) {
    if (item.result === "missing_record") decisions[item.id] = "add";
  }
  return decisions;
}

export function allDecided(report: ReconcileReport, decisions: Record<string, ReconcileDecision>): boolean {
  return report.items.filter(needsConfirm).every((item) => decisions[item.id] !== undefined);
}

// 确认后要更新的内容，一条一句话，给"核对完成"页展示。
// 这就是"回流"：用户的确认会修正交易记录和以后的推荐。
export function outcomeLines(
  report: ReconcileReport,
  decisions: Record<string, ReconcileDecision>,
): string[] {
  const lines: string[] = [];
  const matched = report.items.filter((item) => !needsConfirm(item));
  if (matched.length > 0) {
    lines.push(`${matched.map((item) => item.merchant).join("、")} 和预计一致，标记为已核对`);
  }
  for (const item of report.items.filter(needsConfirm)) {
    const decision = decisions[item.id];
    const expected = item.expectedCashback ? formatMoney(item.expectedCashback) : "";
    if (decision === "not_yet") {
      lines.push(`${item.merchant} 的 ${expected} 返现记为"待到账"，下次核对再看`);
    } else if (decision === "out_of_scope") {
      lines.push(
        `记住了：${item.merchant} 不在"${report.campaignTitle}"范围，以后推荐不再算这家的返现，本月预计返现减少 ${expected}`,
      );
    } else if (decision === "add") {
      lines.push(`补记 1 笔漏掉的交易：${item.merchant} ${formatMoney(item.spend)}`);
    } else if (decision === "ignore") {
      lines.push(`忽略了 ${item.merchant}，不计入交易记录`);
    }
  }
  return lines;
}
