// 删掉一笔：DELETE /api/transactions/<id>（M4 第 5 小步）。
// 只能删对话里说的、还没和 Apple Pay 或短信对上的"待匹配"（用户记错了）；自动记的、手动补录的都删不了。

import { apiDenied } from "@/lib/access";
import { removeClaim } from "@/lib/transactions/claims";
import { ownerId } from "@/lib/transactions/owner";
import { defaultStore } from "@/lib/transactions/store";

export async function DELETE(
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
  const result = await removeClaim(store, ownerId, id);
  return Response.json(result, { status: result.ok ? 200 : 400 });
}
