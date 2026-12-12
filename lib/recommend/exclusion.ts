// 用户核对账单时确认过"这家店不在这个活动范围"（M5 第 5 小步）：以后推荐、算预计返现都不再算这家店的这个活动。
// 项目主人定（2026-12-09）：只排除这家店的这一个活动，同一家店的别的活动照算（比如建行 5% 不算了，1% 还算）。
// 每个用户自己一份（存在数据库里），不写进公开的商户备注表：一个人的账单说明不了所有人的情况。

import { lookupCategory } from "../merchant-categories";

export interface MerchantExclusion {
  campaignId: string;
  merchantKey: string; // merchantKey() 归一化以后的店名，比对用
  merchant: string; // 原来的店名，显示用
  at: string; // 什么时候确认的（ISO）
  reportId: string; // 哪一次核对确认的
}

// 店名归一化：常见商户表里有的用表里的标准名（短信里的"WOOLWORTHS/UNDERCROFT…"和 Apple Pay 的"Woolworths"是同一家），
// 再去掉大小写、空格和符号
export function merchantKey(name: string): string {
  const standard = lookupCategory(name)?.name ?? name;
  return standard.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

// 这家店的这个活动是不是被排除了。店名完全一样，或者包含被排除的店名（"Costco Docklands"包含"costco"）；
// 太短的名字（不到 4 个字符）只认完全一样，免得误伤
export function isExcluded(
  list: MerchantExclusion[] | undefined,
  campaignId: string,
  merchant: string | undefined,
): boolean {
  if (!list?.length || !merchant) return false;
  const key = merchantKey(merchant);
  if (!key) return false;
  return list.some(
    (e) =>
      e.campaignId === campaignId &&
      (e.merchantKey === key ||
        (e.merchantKey.length >= 4 && key.includes(e.merchantKey))),
  );
}
