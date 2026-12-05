// Apple Pay 记账接口：POST /api/ingest/apple-pay（M4 第 1 小步，PRD F3）。
// iOS 快捷指令的"交易"自动化在付款后调用，请求头带口令，请求体：
//   { "card": "钱包里的卡名", "merchant": "商户", "amount": "A$58.00", "time": "2026-12-05T19:52:10+11:00" }
// 回复里的 message 是一句话，快捷指令可以直接弹通知显示。
// 银行短信先到了的，这里会和那条短信合成一笔（第 3 小步）。

import { fallbackFx } from "@/lib/fx";
import { deepseekCategoryGuesser } from "@/lib/transactions/category-model";
import { handleApplePay } from "@/lib/transactions/http";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
import { defaultStore } from "@/lib/transactions/store";

export async function POST(request: Request) {
  return handleApplePay(request, {
    token: process.env.CARD_PILOT_INGEST_TOKEN,
    store: defaultStore(),
    userId: ownerId,
    userCards: ownerCards(),
    // 只用来判断和短信是不是同一笔（允许 3% 误差），备用汇率就够
    fx: fallbackFx,
    now: new Date(),
    newId: () => crypto.randomUUID(),
    // 商户不在常见商户表里时，记好以后让模型猜类别（第 4 小步）
    guessCategory: deepseekCategoryGuesser,
  });
}
