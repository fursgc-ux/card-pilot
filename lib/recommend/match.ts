// 判断一条活动管不管这笔消费：地区、支付渠道、商户。
// 结果分三种：适用、不适用、可能适用（信息不够时不硬猜，交给用户确认）。

import type { CampaignRecord } from "../card-schema";
import type { PaymentMethod, SpendQuery } from "./types";

export type MatchResult =
  { ok: true } | { ok: false; uncertain: boolean; reason: string };

const OK: MatchResult = { ok: true };

// 活动写"境外""境外（含港澳台）"的，中国内地以外都算；写具体国家的要对得上
export function regionMatches(regions: string[], spendRegion: string): boolean {
  return regions.some(
    (region) =>
      (region.startsWith("境外") && spendRegion !== "中国内地") ||
      region.includes(spendRegion),
  );
}

// 渠道怎么读：
// - 只写了"Apple Pay"：必须用 Apple Pay 付，线上线下都行；
// - 写了"线下"或"线上"：看在哪付，Apple Pay 只是其中一种付法（店里用 Apple Pay 也算线下）。
// 例："线下、Apple Pay"的活动，线上用 Apple Pay 付不算。
export function channelMatches(
  channels: CampaignRecord["channels"],
  query: SpendQuery,
  method: PaymentMethod,
): boolean {
  const places = channels.filter((channel) => channel !== "Apple Pay");
  if (places.length === 0) return method === "Apple Pay";
  return places.some((place) => place === query.channel);
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function merchantMatches(
  merchants: CampaignRecord["merchants"],
  query: SpendQuery,
): MatchResult {
  const excluded = merchants.exclude.find(
    (item) =>
      item === query.category ||
      (query.merchant && sameName(item, query.merchant)),
  );
  if (excluded)
    return { ok: false, uncertain: false, reason: `活动排除了"${excluded}"` };

  if (merchants.include === "不限") return OK;

  const { categories, names } = merchants.include;
  if (query.merchant && names.some((name) => sameName(name, query.merchant!)))
    return OK;
  if (query.category && categories.includes(query.category)) return OK;

  const scope = [...categories, ...names].join("、");
  if (!query.category) {
    return {
      ok: false,
      uncertain: true,
      reason: `只限${scope}，不确定这家商户属于哪类`,
    };
  }
  return {
    ok: false,
    uncertain: false,
    reason: `只限${scope}，这笔是${query.category}`,
  };
}

export function campaignMatches(
  campaign: CampaignRecord,
  query: SpendQuery,
  method: PaymentMethod,
): MatchResult {
  if (!regionMatches(campaign.region, query.region)) {
    return {
      ok: false,
      uncertain: false,
      reason: `只限${campaign.region.join("、")}消费`,
    };
  }
  if (!channelMatches(campaign.channels, query, method)) {
    return {
      ok: false,
      uncertain: false,
      reason: `只限${campaign.channels.join("、")}支付`,
    };
  }
  return merchantMatches(campaign.merchants, query);
}
