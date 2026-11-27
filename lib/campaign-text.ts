// 把活动的结构化字段拼成一句人话，如"返 2%，每月最多 ¥200.00、每年最多 ¥2,000.00"。
// 页面只显示这句话；字段本身留给规则计算用，不在界面上重复写数字。

import type { CampaignLevel, CampaignRecord } from "./card-schema";
import { formatMoneyShort as formatMoney } from "./money";

const PER_TEXT: Record<CampaignRecord["caps"][number]["per"], string> = {
  笔: "每笔",
  周: "每周",
  月: "每月",
  季: "每季",
  年: "每年",
  活动期: "活动期内",
};

const THRESHOLD_TEXT: Record<NonNullable<CampaignRecord["threshold"]>["basis"], string> = {
  单笔: "单笔",
  月累计: "当月累计",
  季累计: "当季累计",
  活动期累计: "活动期累计",
};

function rewardText(c: CampaignRecord): string {
  if (c.reward.type === "固定金额") return `返 ${formatMoney(c.reward.amount)}`;
  const percent = `${Math.round(c.reward.rate * 1000) / 10}%`;
  return c.kind === "超额返" ? `超出部分返 ${percent}` : `返 ${percent}`;
}

export function campaignSummary(c: CampaignRecord): string {
  const parts: string[] = [];
  if (c.threshold) {
    const word = c.kind === "超额返" ? "超过" : "满";
    parts.push(`${THRESHOLD_TEXT[c.threshold.basis]}${word} ${formatMoney(c.threshold.amount)}`);
  }
  parts.push(rewardText(c));
  // 返固定金额、上限又正好等于这个金额时（如首笔最高返 5 美元），上限不用再说一遍
  const redundant = (cap: CampaignRecord["caps"][number]) =>
    c.reward.type === "固定金额" && cap.amount.amount === c.reward.amount.amount;
  const caps = c.caps
    .filter((cap) => !redundant(cap))
    .map((cap) => `${PER_TEXT[cap.per]}最多 ${formatMoney(cap.amount)}`);
  if (caps.length > 0) parts.push(caps.join("、"));
  else if (c.caps.length === 0) parts.push("不设上限");
  return parts.join("，");
}

// 交给页面组件的活动：一句话说明加上可追溯信息，不带计算用的原始字段
export interface CampaignView {
  id: string;
  title: string;
  summary: string;
  level: CampaignLevel;
  needEnroll: CampaignRecord["needEnroll"];
  endDate: string;
  sourceType: CampaignRecord["source"]["type"];
  verifiedAt: string;
}

export function toCampaignView(campaign: CampaignRecord, level: CampaignLevel): CampaignView {
  return {
    id: campaign.id,
    title: campaign.title,
    summary: campaignSummary(campaign),
    level,
    needEnroll: campaign.needEnroll,
    endDate: campaign.endDate,
    sourceType: campaign.source.type,
    verifiedAt: campaign.source.verifiedAt,
  };
}
