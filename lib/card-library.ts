// 把三层活动拼成"这张卡能参与的全部活动"。
// 卡活动、银行活动、渠道活动分开存，各写一次；用到某张卡时再按规则拼起来，
// 这样一个银行活动改了，旗下每张卡自动跟着变，不会漏改。

import type { CampaignLevel, CampaignRecord, CardRecord } from "./card-schema";

export interface CardCampaign {
  campaign: CampaignRecord;
  level: CampaignLevel; // 这条活动是从哪一层来的，页面上可以分组显示
}

// 这条活动适不适用于这张卡（只看归属，不看日期）
export function appliesTo(card: CardRecord, campaign: CampaignRecord): boolean {
  const scope = campaign.scope;
  switch (scope.level) {
    case "卡":
      return scope.cardIds.includes(card.id);
    case "银行":
      return scope.bank === card.bank && !scope.excludeCardIds.includes(card.id);
    case "渠道": {
      if (scope.excludeCardIds.includes(card.id)) return false;
      // Apple Pay 活动只给能绑 Apple Pay 的卡；卡组织活动只给同一卡组织的卡
      if (scope.channel === "Apple Pay") return card.applePay;
      return scope.channel === card.network;
    }
  }
}

// 活动今天是否有效：没开始、已过期的都不算（过期活动一律不参与推荐）
export function isActive(campaign: CampaignRecord, today: string): boolean {
  return campaign.startDate <= today && today <= campaign.endDate;
}

const LEVEL_ORDER: Record<CampaignLevel, number> = { 卡: 0, 银行: 1, 渠道: 2 };

// 一张卡今天能参与的全部活动：卡自己的 + 所属银行的 + 卡组织或 Apple Pay 的
export function campaignsForCard(
  card: CardRecord,
  campaigns: CampaignRecord[],
  today: string,
): CardCampaign[] {
  return campaigns
    .filter((campaign) => appliesTo(card, campaign) && isActive(campaign, today))
    .map((campaign) => ({ campaign, level: campaign.scope.level }))
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}
