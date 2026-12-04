// 常见商户类别表：商户名 → 类别。商户在表里，就以表为准，不让模型猜（M3 第 6 步设计评审，第 13 条）。
// 类别一猜错，匹配到的活动就错（比如把 JB Hi-Fi 当成"购物"）。
// 这是按常识归类，不是银行认的商户类别码（MCC）；银行实际认哪类，以后账单核对发现不一样再改。
// 刻意不收：
// - 同一家能对应几类的，如 Flywire（交学费是教育、交房租是留学租房），交给模型按用户说的用途判断；
// - Uber（"Uber" 会把 "Uber Eats" 也匹配成交通）；
// - 验收集里出现的商户，免得表是对着验收题写的（验收集只在最后跑，不能拿它调）。

import { z } from "zod";
import table from "@/data/merchant-categories.json";
import { MERCHANT_CATEGORIES, type MerchantCategory } from "./recommend/types";

const entrySchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  category: z.enum(MERCHANT_CATEGORIES),
  // 只能在网上付、没有门店（网购、外卖平台）：算卡时直接按网上付，不用问用户（B53）
  onlineOnly: z.boolean().default(false),
});

export type MerchantCategoryEntry = z.infer<typeof entrySchema>;

export const merchantCategories = z.array(entrySchema).parse(table);

const norm = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s'’.-]/g, "");

// 用户说的商户名里包含表里的名字或别名就算找到（"Coles Docklands" 也对得上 Coles）。
// 几条都对得上时取最长的那条，"Apple Store" 优先于 "Apple"
export function lookupCategory(
  merchant: string | undefined,
  entries: MerchantCategoryEntry[] = merchantCategories,
): MerchantCategoryEntry | undefined {
  if (!merchant) return undefined;
  const said = norm(merchant);
  let best: { entry: MerchantCategoryEntry; length: number } | undefined;
  for (const entry of entries)
    for (const name of [entry.name, ...entry.aliases]) {
      const n = norm(name);
      // 太短的别名（如 JB）要整个对上，免得误伤
      const hit = n.length <= 2 ? said === n : said.includes(n);
      if (hit && (!best || n.length > best.length))
        best = { entry, length: n.length };
    }
  return best?.entry;
}

export type { MerchantCategory };
