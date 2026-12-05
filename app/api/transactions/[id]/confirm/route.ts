// 待匹配的那笔（对话里说刷了、48 小时没等到 Apple Pay 或短信），用户说是真的：
// POST /api/transactions/<id>/confirm，请求体 { "cardId": "..." }（M4 第 5 小步）。选上卡、算已确认，之后算进活动进度。

import { apiDenied } from "@/lib/access";
import { confirmClaim } from "@/lib/transactions/claims";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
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
  const result = await confirmClaim(
    store,
    ownerId,
    id,
    String(body?.cardId ?? ""),
    ownerCards(),
    new Date(),
  );
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
