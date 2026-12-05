// 给认不出卡的交易选卡：POST /api/transactions/<id>/card，请求体 { "cardId": "..." }（M4 第 2 小步）。
// 同一个钱包卡名的其他交易一起填上，并记住这个卡名，以后自动认。

import { apiDenied } from "@/lib/access";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
import { chooseCard } from "@/lib/transactions/service";
import { defaultStore } from "@/lib/transactions/store";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const store = defaultStore();
  if (!store)
    return Response.json(
      { ok: false, error: "线上还没接数据库" },
      { status: 503 },
    );
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    cardId?: unknown;
  } | null;
  const result = await chooseCard(
    store,
    ownerId,
    id,
    String(body?.cardId ?? ""),
    ownerCards(),
    new Date(),
  );
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
