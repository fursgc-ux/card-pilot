// 该核对账单的提醒：GET /api/reminders（M5 第 6 小步）。首页那一条提醒从这里读，交易页的随 /api/transactions 一起读。
// 只交回"哪张卡、为什么该核对"，不带交易明细。

import { apiDenied } from "@/lib/access";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { ownerId, ownerProgressContext } from "@/lib/transactions/owner";
import { remindersFor } from "@/lib/transactions/service";
import { defaultStore } from "@/lib/transactions/store";

export async function GET(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const today = appToday();
  try {
    return Response.json({
      reminders: await remindersFor(
        defaultStore(),
        ownerId,
        ownerProgressContext(today, await fxFor(today)),
        new Date(),
      ),
    });
  } catch {
    // 提醒不是要紧功能：数据库一时连不上，首页照常显示，只是没有提醒
    console.error("[reminders] failed");
    return Response.json({ reminders: [] });
  }
}
