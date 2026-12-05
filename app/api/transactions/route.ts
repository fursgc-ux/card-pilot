// 交易页的数据：GET /api/transactions 列出记录和活动进度；POST /api/transactions 手动补录一笔（M4 第 2 小步）。
// 一条真实记录都没有时，GET 交回示例交易和示例进度，并标 demo: true。
// 每笔返多少、活动进度，都是每次从交易记录现算的（第 4 小步，lib/transactions/progress.ts）。
// 现在只在本机用，没有登录；第 6 小步部署时整个网站加访问口令。

import { apiDenied } from "@/lib/access";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { deepseekCategoryGuesser } from "@/lib/transactions/category-model";
import {
  ownerCards,
  ownerId,
  ownerProgressContext,
} from "@/lib/transactions/owner";
import { addManual, listForPage } from "@/lib/transactions/service";
import { defaultStore } from "@/lib/transactions/store";

export async function GET(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const today = appToday();
  return Response.json(
    await listForPage(
      defaultStore(),
      ownerId,
      ownerProgressContext(today, await fxFor(today)),
      new Date(),
    ),
  );
}

export async function POST(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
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
    deepseekCategoryGuesser,
  );
  return Response.json(result, { status: result.ok ? 201 : 400 });
}
