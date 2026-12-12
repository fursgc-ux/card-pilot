// 确认核对结果：POST /api/reconcile/apply（M5 第 5 小步）。JSON 里带核对报告的 id 和每一项的选择，
// 服务器按存下来的那份报告改交易记录、记住"不在活动范围"的店（lib/statement/apply.ts）。

import { apiDenied } from "@/lib/access";
import { handleApply } from "@/lib/statement/http";
import { deepseekCategoryGuesser } from "@/lib/transactions/category-model";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
import { defaultStore } from "@/lib/transactions/store";

export async function POST(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  return handleApply(request, {
    store: defaultStore(),
    userId: ownerId,
    userCards: ownerCards(),
    now: new Date(),
    newId: () => crypto.randomUUID(),
    guess: deepseekCategoryGuesser,
  });
}
