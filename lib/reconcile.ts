// 核对相关的计算：报告里的汇总数字、确认后要更新什么，全部由代码算，不让大模型算。

import { formatMoney, type Money } from "./money";
import type {
  ReconcileDecision,
  ReconcileItem,
  ReconcileReport,
  ShortfallKind,
} from "./types";

function sumCny(values: Money[]): Money {
  return {
    amount: values.reduce((sum, m) => sum + m.amount, 0),
    currency: "CNY",
  };
}

export function needsConfirm(item: ReconcileItem): boolean {
  return item.result !== "match";
}

// 报告顶部的汇总：共几笔、一致几笔、要确认几笔，预计返多少、账单实际返多少。
// 真实核对的合计由服务器换算成人民币（totals，建行是人民币、工行中行是澳元，不能直接相加）；示例报告全是人民币，这里直接加
export function summarize(report: ReconcileReport) {
  const { items } = report;
  return {
    total: items.length,
    matched: items.filter((item) => !needsConfirm(item)).length,
    toConfirm: items.filter(needsConfirm).length,
    expected:
      report.totals?.expected ??
      sumCny(
        items.flatMap((item) =>
          item.expectedCashback ? [item.expectedCashback] : [],
        ),
      ),
    actual:
      report.totals?.actual ??
      sumCny(
        items.flatMap((item) =>
          item.actualCashback ? [item.actualCashback] : [],
        ),
      ),
  };
}

// 默认选项：漏记的交易默认补进记录、返多了的默认"知道了"；返现少了的、账单上没有的不给默认，必须用户自己选
export function defaultDecisions(
  report: ReconcileReport,
): Record<string, ReconcileDecision> {
  const decisions: Record<string, ReconcileDecision> = {};
  for (const item of report.items) {
    if (item.result === "missing_record") decisions[item.id] = "add";
    // 返多了只有"知道了"一个选项，不用再点
    if (item.result === "mismatch" && !item.reasons)
      decisions[item.id] = "ignore";
  }
  return decisions;
}

export function allDecided(
  report: ReconcileReport,
  decisions: Record<string, ReconcileDecision>,
): boolean {
  return report.items
    .filter(needsConfirm)
    .every((item) => decisions[item.id] !== undefined);
}

// 每种情况能选什么（网页的按钮和服务器的检查用同一份，M5 第 5 小步）
export function allowedDecisions(item: ReconcileItem): ReconcileDecision[] {
  switch (item.result) {
    case "missing_record":
      return ["add", "ignore"];
    case "record_only":
      return ["wait", "remove"]; // 项目主人定（2026-12-09）：列出来让用户选，不自动删
    case "mismatch":
      // 返少了：还没到 / 这笔不返 / 不在活动范围（还差的活动里有按商户类别认的才给）；返多了只是知道一声
      if (!item.reasons) return ["ignore"];
      return item.scopeCampaignIds?.length
        ? ["not_yet", "accept", "out_of_scope"]
        : ["not_yet", "accept"];
    default:
      return [];
  }
}

// 选"这笔不返"时说的原因：只有额度、资金池、报名这几种是"银行没错、就是不返"
const WHY: Record<ShortfallKind, string> = {
  cap: "额度满了",
  quota: "资金池用完了",
  enroll: "报名前刷的",
  timing: "",
  category: "",
};

export function whyNoReward(item: ReconcileItem): string {
  const reason = item.reasons?.find((r) => WHY[r.kind]);
  return reason ? WHY[reason.kind] : "银行没返";
}

// 选"不在活动范围"后这笔少算多少：还差的活动里被排除的那几个
function excludedAmount(item: ReconcileItem): string {
  const ids = item.scopeCampaignIds ?? [];
  const lines = (item.missingLines ?? []).filter((l) =>
    ids.includes(l.key.split(":")[0]),
  );
  if (lines.length === 0) return owed(item);
  return formatMoney({
    amount: lines.reduce((sum, l) => sum + l.amount.amount, 0),
    currency: "CNY",
  });
}

// 还没返的那部分：一行返现都没到的是预计的全部；只返了一部分（两个活动只返了一个）的是差额。
// 返的是澳元（中行）没法直接和人民币的预计相减，就不写数
function owed(item: ReconcileItem): string {
  const want = item.expectedCashback;
  const got = item.actualCashback;
  if (!want) return "";
  if (!got) return formatMoney(want);
  if (got.currency !== want.currency) return "";
  return formatMoney({
    amount: Math.max(0, want.amount - got.amount),
    currency: want.currency,
  });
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
    const names = matched
      .slice(0, 3)
      .map((item) => item.merchant)
      .join("、");
    lines.push(
      matched.length > 3
        ? `${names} 等 ${matched.length} 笔和账单一致，标记为已核对`
        : `${names} 和账单一致，标记为已核对`,
    );
  }
  for (const item of report.items.filter(needsConfirm)) {
    const decision = decisions[item.id];
    const expected = owed(item);
    if (decision === "not_yet") {
      lines.push(
        `${item.merchant} ${item.actualCashback ? "还差" : ""}的${expected ? ` ${expected} ` : ""}返现记为"待到账"，下次核对再看`,
      );
    } else if (decision === "out_of_scope") {
      const campaign = item.campaignTitle ?? report.campaignTitle ?? "这个活动";
      const less = excludedAmount(item);
      lines.push(
        `记住了：${item.merchant} 不在"${campaign}"范围，以后推荐和预计返现都不算这家的这个活动${less ? `，这笔少算 ${less}` : ""}`,
      );
    } else if (decision === "accept") {
      // 这笔就是不返：额度满了、资金池用完、报名前刷的（M5 第 5 小步）
      const why = whyNoReward(item);
      lines.push(
        `${item.merchant} ${item.actualCashback ? "还差" : ""}的${expected ? ` ${expected} ` : ""}返现不等了（${why}），这笔按银行实际返的算`,
      );
    } else if (decision === "add") {
      lines.push(
        `补记 1 笔漏掉的交易：${item.merchant} ${formatMoney(item.spend)}`,
      );
    } else if (decision === "ignore" && item.result === "mismatch") {
      // 返多了、预计不返却返了：按账单实际返的记下，多半是规则漏了什么
      const got = item.actualCashback ? formatMoney(item.actualCashback) : "";
      lines.push(
        `${item.merchant} 按账单实际返的 ${got} 记下了（比预计多，回头查规则是不是漏算了）`,
      );
    } else if (decision === "ignore") {
      lines.push(`忽略了 ${item.merchant}，不计入交易记录`);
    } else if (decision === "wait") {
      lines.push(
        `${item.merchant} ${formatMoney(item.spend)} 还没入账，留着，下次核对再看`,
      );
    } else if (decision === "remove") {
      lines.push(`删掉记错的一笔：${item.merchant} ${formatMoney(item.spend)}`);
    }
  }
  return lines;
}
