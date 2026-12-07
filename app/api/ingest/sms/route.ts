// 银行短信记账接口：POST /api/ingest/sms（M4 第 3 小步，PRD F3）。
// iOS 快捷指令的"信息"自动化在收到建行、工行、中行的消费短信（和工行的返利短信，M5 第 2 小步）时调用（含"验证码"的在手机上就过滤掉），请求头带口令，请求体：
//   { "text": "短信原文", "time": "收到短信那一刻的手机时间，如 2026-12-05T19:52:40+11:00" }
// 服务器读完就丢掉原文；回复里的 message 是一句话，快捷指令可以直接弹通知显示。

import { appToday } from "@/lib/dates";
import { fallbackFx } from "@/lib/fx";
import { deepseekCategoryGuesser } from "@/lib/transactions/category-model";
import { handleSms } from "@/lib/transactions/http";
import {
  ownerCards,
  ownerId,
  ownerProgressContext,
} from "@/lib/transactions/owner";
import { deepseekSmsReader } from "@/lib/transactions/sms-model";
import { defaultStore } from "@/lib/transactions/store";

export async function POST(request: Request) {
  return handleSms(request, {
    token: process.env.CARD_PILOT_INGEST_TOKEN,
    store: defaultStore(),
    userId: ownerId,
    userCards: ownerCards(),
    // 只用来判断两边金额是不是同一笔（允许 3% 误差），备用汇率就够，不用每次联网取
    fx: fallbackFx,
    now: new Date(),
    newId: () => crypto.randomUUID(),
    // 商户不在常见商户表里时，记好以后让模型猜类别（第 4 小步）
    guessCategory: deepseekCategoryGuesser,
    readSms: deepseekSmsReader,
    // 工行返利短信要知道每笔预计返多少（M5 第 2 小步）：和交易页同一套算法、同一张备用汇率
    progress: ownerProgressContext(appToday(), fallbackFx),
  });
}
