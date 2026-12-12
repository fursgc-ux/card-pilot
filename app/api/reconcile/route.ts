// 核对账单：POST /api/reconcile（M5 第 4 小步）。表单里带 cardId 和 1–5 张账单截图，交回核对报告。
// 截图交给 DeepSeek 读（2026-12-09 评测选定，lib/statement/read.ts），读完就丢，不存。
// 报告存一份（第 5 小步），用户确认后由 /api/reconcile/apply 按这份改记录。

import { apiDenied } from "@/lib/access";
import { campaigns } from "@/lib/cards";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { handleReconcile } from "@/lib/statement/http";
import { STATEMENT_PROVIDER, statementReader } from "@/lib/statement/read";
import {
  ownerCards,
  ownerId,
  ownerProgressContext,
} from "@/lib/transactions/owner";
import { defaultStore } from "@/lib/transactions/store";

// 几张截图同时读，DeepSeek 一张两三秒；留够余量
export const maxDuration = 60;

export async function POST(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const today = appToday();
  return handleReconcile(request, {
    read: statementReader(STATEMENT_PROVIDER),
    store: defaultStore(),
    userId: ownerId,
    cardIds: ownerCards().map((c) => c.id),
    progress: ownerProgressContext(today, await fxFor(today)),
    campaigns,
    now: new Date(),
    newId: () => crypto.randomUUID(),
  });
}
