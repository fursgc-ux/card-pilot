// 用户在核对报告里点完、按"确认"以后，按存下来的那份报告改记录（M5 第 5 小步"回流"）。
// 网页只交回"每一项选了什么"；报告内容（哪笔、多少钱、还差哪几个活动）从数据库里读，网页改不了。
//
// 每种选择改什么：
// - 一致：标"已核对"，记下账单上实际返了多少（交易页显示"已返 ¥X，和预计一致"）
// - 还没到账：记下"核对过，返现还没到"，下次核对再看；Apple Pay 那笔还是"待确认"的改成"已确认"（账单上已经有了）
// - 这笔不返（额度满了、资金池用完、报名前刷的）：标"已核对"，这笔还差的那几个活动按 0 算（进度、预计返现跟着变）
// - 不在活动范围：标"已核对"，另记一条"这家店不算这个活动"，以后推荐和预计返现都不算（只排除这一个活动，项目主人定）
// - 返多了，知道了：标"已核对"，按账单实际返的记下
// - 漏记的，补进记录：新记一笔，来源"账单"，直接"已核对"；商户类别和手动补录一样让模型猜
// - 账单上没有的，删掉：真删（项目主人定）；存下来的报告里还有它的日期、商户、金额，删错了能照着补
// - 忽略、还没入账等等再看：不改
//
// 先把"已确认"存进报告，再改记录：改到一半出错，也不会因为再点一次把漏记的那笔补两遍。

import type { CardRecord } from "../card-schema";
import { merchantKey, type MerchantExclusion } from "../recommend/exclusion";
import {
  allowedDecisions,
  needsConfirm,
  outcomeLines,
  whyNoReward,
} from "../reconcile";
import { fillCategory, type CategoryGuesser } from "../transactions/category";
import type { TransactionStore } from "../transactions/store";
import type { StatementCheck, Transaction } from "../transactions/types";
import type {
  ReconcileDecision,
  ReconcileItem,
  Reconciliation,
} from "../types";
import { screenInput } from "../understand/guard";

export interface ApplyDeps {
  store: TransactionStore;
  userId: string;
  userCards: CardRecord[];
  now: Date;
  newId: () => string;
  guess?: CategoryGuesser; // 补记那笔的商户类别；不传就不猜（测试用）
}

export type ApplyResult =
  | { ok: true; lines: string[]; changed: number }
  | { ok: false; status: number; error: string };

const DECISIONS: ReconcileDecision[] = [
  "not_yet",
  "out_of_scope",
  "add",
  "ignore",
  "wait",
  "remove",
  "accept",
];

// 网页交回来的选择：每个要确认的项都要有，而且是这一项能选的
export function checkDecisions(
  rec: Reconciliation,
  raw: unknown,
): Record<string, ReconcileDecision> | string {
  if (!raw || typeof raw !== "object") return "没收到你的选择";
  const given = raw as Record<string, unknown>;
  const decisions: Record<string, ReconcileDecision> = {};
  for (const item of rec.report.items.filter(needsConfirm)) {
    const d = given[item.id];
    if (typeof d !== "string" || !DECISIONS.includes(d as ReconcileDecision))
      return "还有没选好的，先选好每一笔的情况";
    if (!allowedDecisions(item).includes(d as ReconcileDecision))
      return "有一笔的选择不对，刷新页面重新核对一次";
    decisions[item.id] = d as ReconcileDecision;
  }
  return decisions;
}

const event = (at: string, what: string) => ({ at, what });

export async function applyDecisions(
  rec: Reconciliation,
  decisions: Record<string, ReconcileDecision>,
  deps: ApplyDeps,
): Promise<ApplyResult> {
  if (rec.applied)
    return { ok: false, status: 409, error: "这份核对已经确认过了" };
  const { store, userId } = deps;
  const at = deps.now.toISOString();
  const lines = outcomeLines(rec.report, decisions);
  await store.saveReconciliation({ ...rec, applied: { at, decisions, lines } });

  const txs = new Map((await store.list(userId)).map((t) => [t.id, t]));
  const card = deps.userCards.find((c) => c.id === rec.cardId);
  const exclusions: MerchantExclusion[] = [];
  let changed = 0;

  for (const item of rec.report.items) {
    const decision: ReconcileDecision | "match" =
      item.result === "match" ? "match" : decisions[item.id];
    const tx = item.txId ? txs.get(item.txId) : undefined;

    if (item.result === "missing_record") {
      if (decision !== "add" || !card || screenInput(item.merchant).blocked)
        continue;
      const added: Transaction = {
        id: deps.newId(),
        userId,
        cardId: card.id,
        cardLabel: `${card.short}${card.name}`,
        merchant: item.merchant,
        amount: item.spend,
        localDate: item.date,
        localTime: null,
        kind: item.rowKind ?? "purchase",
        source: "statement",
        seenBy: ["statement"],
        status: "reconciled",
        history: [event(at, "核对账单时补记")],
      };
      await store.add(added);
      await fillCategory(store, added, deps.guess);
      changed += 1;
      continue;
    }

    if (!tx) continue; // 报告出来以后，这笔已经被删了或改了：跳过
    if (item.result === "record_only") {
      if (decision === "remove") {
        await store.remove(tx.id);
        changed += 1;
      }
      continue;
    }

    const check = statementCheck(item, decision, rec.id, at);
    if (!check) continue;
    if (decision === "out_of_scope")
      for (const campaignId of item.scopeCampaignIds ?? [])
        exclusions.push({
          campaignId,
          merchantKey: merchantKey(tx.merchant),
          merchant: tx.merchant,
          at,
          reportId: rec.id,
        });
    await store.update({
      ...tx,
      status:
        decision === "not_yet"
          ? tx.status === "pending"
            ? "confirmed"
            : tx.status
          : "reconciled",
      checked: check,
      history: [...tx.history, event(at, HISTORY[decision] ?? "和账单核对过")],
    });
    changed += 1;
  }

  if (exclusions.length) await store.addExclusions(userId, exclusions);
  return { ok: true, lines, changed };
}

const HISTORY: Partial<Record<ReconcileDecision | "match", string>> = {
  match: "和账单核对过：一致",
  not_yet: "和账单核对过：返现还没到，下次再看",
  accept: "和账单核对过：这笔不返",
  out_of_scope: "和账单核对过：这家不在活动范围",
  ignore: "和账单核对过：返的和预计不一样，按账单记下",
};

function statementCheck(
  item: ReconcileItem,
  decision: ReconcileDecision | "match",
  reportId: string,
  at: string,
): StatementCheck | null {
  const base = { at, reportId, cashback: item.actualCashback };
  switch (decision) {
    case "match":
      return { ...base, outcome: "match" };
    case "not_yet":
      return { ...base, outcome: "not_yet" };
    case "accept":
      return {
        ...base,
        outcome: "accept",
        dropped: (item.missingLines ?? []).map((l) => l.key),
        why: whyNoReward(item),
      };
    case "out_of_scope":
      return { ...base, outcome: "out_of_scope" };
    case "ignore":
      return { ...base, outcome: "ignore" };
    default:
      return null;
  }
}
