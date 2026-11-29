// 算一条活动对这笔消费能返多少：先看门槛，再按比例或固定金额算，最后用各条上限截一刀。
// 返现向下取到分（宁可少算，不多算）；汇率换算四舍五入到分。

import type { CampaignRecord } from "../card-schema";
import { convert, type FxTable } from "../fx";
import { formatMoney, type Currency, type Money } from "../money";
import type { CampaignUsage, CapPer, SpendPeriod, SpendQuery } from "./types";

export interface RewardCalc {
  status: "ok" | "未达门槛" | "已封顶";
  amount: Money;
  reasons: string[];
  capRemaining?: Money;
  uncapped?: Money; // 被每周、每月这类额度截住时，额度没用掉的话本来能返多少
}

const PER_LABEL: Record<CapPer, string> = {
  笔: "每笔",
  周: "每周",
  月: "每月",
  季: "每季",
  年: "每年",
  活动期: "活动期内",
};
const CURRENT_LABEL: Record<CapPer, string> = {
  笔: "这笔",
  周: "本周",
  月: "本月",
  季: "本季",
  年: "今年",
  活动期: "活动期内",
};
const BASIS_PERIOD: Record<string, SpendPeriod> = {
  月累计: "月",
  季累计: "季",
  活动期累计: "活动期",
};

// 按户算的活动，同一个人名下几张卡共用额度；按卡算的，每张卡各算各的
export function usageKey(campaign: CampaignRecord, cardId: string): string {
  return campaign.countBy === "卡" ? `${campaign.id}:${cardId}` : campaign.id;
}

// 返现用什么币种算：固定金额看活动写的币种；按比例的看上限的币种，没有上限就按入账币种
export function rewardCurrency(
  campaign: CampaignRecord,
  posted: Currency,
): Currency {
  if (campaign.reward.type === "固定金额")
    return campaign.reward.amount.currency;
  return campaign.caps[0]?.amount.currency ?? posted;
}

const zero = (currency: Currency): Money => ({ amount: 0, currency });

export function computeReward(
  campaign: CampaignRecord,
  query: SpendQuery,
  posted: Currency,
  usage: CampaignUsage | undefined,
  fx: FxTable,
): RewardCalc {
  const currency = rewardCurrency(campaign, posted);
  const reasons: string[] = [];

  // 1. 门槛：这笔（或本期累计）够不够；超额返只返超出门槛的那部分
  let base = convert(query.amount, currency, fx); // 按比例返时，拿来乘比例的金额
  const threshold = campaign.threshold;
  if (threshold) {
    const t = threshold.amount;
    const spend = convert(query.amount, t.currency, fx).amount;
    const period = BASIS_PERIOD[threshold.basis];
    const prevMoney = period ? usage?.spent?.[period] : undefined;
    const prev = prevMoney ? convert(prevMoney, t.currency, fx).amount : 0;
    const after = prev + spend;
    const basisText =
      threshold.basis === "单笔" ? "单笔" : `${CURRENT_LABEL[period!]}累计`;

    if (campaign.kind === "超额返") {
      const portion =
        Math.max(0, after - t.amount) - Math.max(0, prev - t.amount);
      if (portion === 0) {
        reasons.push(
          `${basisText}超过 ${formatMoney(t)} 的部分才返，算上这笔是 ${formatMoney({ amount: after, currency: t.currency })}`,
        );
        return { status: "未达门槛", amount: zero(currency), reasons };
      }
      base = convert({ amount: portion, currency: t.currency }, currency, fx);
      reasons.push(
        `超过 ${formatMoney(t)} 的 ${formatMoney({ amount: portion, currency: t.currency })} 参与返现`,
      );
    } else if (after < t.amount) {
      reasons.push(
        `${basisText}满 ${formatMoney(t)} 才返，还差 ${formatMoney({ amount: t.amount - after, currency: t.currency })}`,
      );
      return { status: "未达门槛", amount: zero(currency), reasons };
    } else if (campaign.kind === "满额返" && period && prev >= t.amount) {
      reasons.push(`${CURRENT_LABEL[period]}已经达标拿过了`);
      return { status: "已封顶", amount: zero(currency), reasons };
    }
  }

  // 2. 按比例，或固定金额
  const reward = campaign.reward;
  let amount =
    reward.type === "固定金额"
      ? convert(reward.amount, currency, fx).amount
      : Math.floor(base.amount * reward.rate);
  if (reward.type === "比例")
    reasons.push(`返 ${+(reward.rate * 100).toFixed(2)}%`);
  else reasons.push(`返 ${formatMoney(reward.amount)}`);
  // 首笔返是"返这笔的 100%，最高 X"：这笔比 X 少，就只返这笔的金额
  if (campaign.kind === "首笔返" && amount > base.amount) {
    amount = base.amount;
    reasons.push("这笔金额比最高返现少，按这笔金额返");
  }

  // 3. 上限：几条同时生效，取最紧的那条
  // 先记下"只按每笔上限算"能返多少：如果最后被每周、每月这类额度截住，这就是"额度没用掉的话本来能返的"
  const perTxnCaps = campaign.caps
    .filter((cap) => cap.per === "笔")
    .map((cap) => convert(cap.amount, currency, fx).amount);
  const fresh = Math.min(amount, ...perTxnCaps);
  let capRemaining: Money | undefined;
  for (const cap of campaign.caps) {
    const capAmount = convert(cap.amount, currency, fx).amount;
    const usedMoney = cap.per === "笔" ? undefined : usage?.earned?.[cap.per];
    const used = usedMoney ? convert(usedMoney, currency, fx).amount : 0;
    const remaining = Math.max(0, capAmount - used);
    if (amount > remaining) {
      reasons.push(
        cap.per === "笔"
          ? `${PER_LABEL[cap.per]}最多返 ${formatMoney(cap.amount)}`
          : `${PER_LABEL[cap.per]}最多返 ${formatMoney(cap.amount)}，${CURRENT_LABEL[cap.per]}只剩 ${formatMoney({ amount: remaining, currency })}`,
      );
      amount = remaining;
    }
    if (cap.per !== "笔") {
      const left = { amount: remaining - amount, currency };
      if (!capRemaining || left.amount < capRemaining.amount)
        capRemaining = left;
    }
  }

  const uncapped = amount < fresh ? { amount: fresh, currency } : undefined;
  if (amount === 0) {
    return {
      status: "已封顶",
      amount: zero(currency),
      reasons: [...reasons, "额度已用完"],
      capRemaining,
      uncapped,
    };
  }
  return {
    status: "ok",
    amount: { amount, currency },
    reasons,
    capRemaining,
    uncapped,
  };
}
