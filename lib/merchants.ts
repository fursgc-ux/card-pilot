// 商户备注表：有些商户刷卡时银行认的类别，和常识里的类别不一样。
// 例：Costco 大家都当超市，但它的商户类别码（MCC，银行判断"这笔算哪类消费"用的编号）一般是仓储会员店，
// 银行的"超市 5%"可能不认。引擎照常按超市算，但会提醒用户这条活动可能拿不到。
// 数据在 data/merchants.json，读的时候先过 zod 检查；以后账单核对发现"这家不在范围"，也补进这里（B20）。

import { z } from "zod";
import merchantsJson from "@/data/merchants.json";
import { MERCHANT_CATEGORIES } from "./recommend/types";

const merchantNoteSchema = z.object({
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)).default([]),
  // 这家商户在哪些类别上可能不算数
  doubtfulCategories: z.array(z.enum(MERCHANT_CATEGORIES)).min(1, {
    error: "至少写一个可能不算数的类别",
  }),
  note: z.string().min(1), // 给用户看的提醒，会原样进回答
  source: z.object({
    type: z.enum(["官方", "社区"]), // 社区来源在说明里写"仅供参考"
    basis: z.string().min(1, { error: "要写清依据" }),
    url: z.url().optional(),
    verifiedAt: z.iso.date(),
  }),
});

export type MerchantNote = z.infer<typeof merchantNoteSchema>;

export const merchantNotes = z.array(merchantNoteSchema).parse(merchantsJson);

const norm = (text: string) => text.trim().toLowerCase();

// 用户说的商户名里包含表里的名字或别名就算找到，如"Costco Docklands"也能对上 Costco
export function findMerchantNote(
  notes: MerchantNote[],
  merchant: string | undefined,
): MerchantNote | undefined {
  if (!merchant) return undefined;
  const said = norm(merchant);
  return notes.find((note) =>
    [note.name, ...note.aliases].some((name) => said.includes(norm(name))),
  );
}
