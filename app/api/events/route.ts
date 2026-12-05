// 埋点接口：POST /api/events，记下用户点了"就用这张"还是"换一张"，用来算推荐被采纳的比例。
// 现在只写进服务器日志（本机是终端，部署后是 Vercel 的日志），M4 接上数据库再正式存。
// 隐私：只收卡的 id 和商户名，不收用户说的原话、金额和任何卡号。

import { apiDenied } from "@/lib/access";

const EVENTS = ["就用这张", "换一张"] as const;
const ID = /^[a-z0-9-]{1,60}$/;

export async function POST(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const event = body?.event;
  const cardId = body?.cardId;
  const alternativeCardId = body?.alternativeCardId ?? null;
  const merchant =
    typeof body?.merchant === "string" ? body.merchant.slice(0, 40) : null;

  const valid =
    EVENTS.includes(event as (typeof EVENTS)[number]) &&
    typeof cardId === "string" &&
    ID.test(cardId) &&
    (alternativeCardId === null ||
      (typeof alternativeCardId === "string" && ID.test(alternativeCardId)));
  if (!valid) return Response.json({ error: "事件格式不对" }, { status: 400 });

  console.log(
    "[埋点]",
    JSON.stringify({
      event,
      cardId,
      alternativeCardId,
      merchant,
      at: new Date().toISOString(),
    }),
  );
  return new Response(null, { status: 204 });
}
