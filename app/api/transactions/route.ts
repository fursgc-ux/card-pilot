// 交易页的数据：GET /api/transactions 列出记录；POST /api/transactions 手动补录一笔（M4 第 2 小步）。
// 一条真实记录都没有时，GET 交回示例交易并标 demo: true。
// 现在只在本机用，没有登录；第 6 小步部署时整个网站加访问口令。

import { appToday } from "@/lib/dates";
import { ownerCards, ownerId } from "@/lib/transactions/owner";
import { addManual, listForPage } from "@/lib/transactions/service";
import { defaultStore } from "@/lib/transactions/store";

export async function GET() {
  return Response.json(await listForPage(defaultStore(), ownerId));
}

export async function POST(request: Request) {
  const store = defaultStore();
  if (!store)
    return Response.json(
      { ok: false, error: "线上还没接数据库，现在只能在本机开发时补录" },
      { status: 503 },
    );
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object")
    return Response.json(
      { ok: false, error: "请求不是 JSON" },
      { status: 400 },
    );
  const result = await addManual(
    store,
    ownerId,
    input,
    ownerCards(),
    appToday(),
    new Date(),
    () => crypto.randomUUID(),
  );
  return Response.json(result, { status: result.ok ? 201 : 400 });
}
