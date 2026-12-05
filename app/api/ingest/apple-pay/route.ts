// Apple Pay 记账接口：POST /api/ingest/apple-pay（M4 第 1 小步，PRD F3）。
// iOS 快捷指令的"交易"自动化在付款后调用，请求头带口令，请求体：
//   { "card": "钱包里的卡名", "merchant": "商户", "amount": "A$58.00", "time": "2026-12-05T19:52:10+11:00" }
// 回复里的 message 是一句话，快捷指令可以直接弹通知显示。

import { handleApplePay } from "@/lib/transactions/http";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
import { defaultStore } from "@/lib/transactions/store";

export async function POST(request: Request) {
  return handleApplePay(request, {
    token: process.env.CARD_PILOT_INGEST_TOKEN,
    store: defaultStore(),
    userId: ownerId,
    userCards: ownerCards(),
    now: new Date(),
    newId: () => crypto.randomUUID(),
  });
}
