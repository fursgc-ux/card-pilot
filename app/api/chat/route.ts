// 对话接口：POST /api/chat（M3 第 6 步重构第 3 小步，和旧的 /api/ask 并行，新页面跑通、评测追平后再换掉旧的）。
// 请求体是 AI SDK 页面端 useChat 发来的格式：{ id: 会话 id, messages: 整段对话 }。
// 返回 AI SDK 的界面消息流：工具结果（卡片、比价进度、快捷选项）实时推，模型的话核对完数字再推。
// 用户是示例用户（data/mock/cards.ts）；本月已用额度要等 M4 接数据库，现在按都没用算。
// 隐私：卡号、验证码在调模型之前拦下（lib/chat/run.ts）；控制台只记数量，不记用户原话；
// 事件日志只在本机开发时写进 data/private（lib/chat/log.ts）。

import { createUIMessageStreamResponse, safeValidateUIMessages } from "ai";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "@/data/mock/cards";
import { chatStream, prepareMessages } from "@/lib/chat/run";
import { campaigns, cards } from "@/lib/cards";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { merchantNotes } from "@/lib/merchants";

// Vercel 免费版（Hobby）一次请求最多 300 秒；比价最多 150 秒，主 Agent 前后几步留足余量
export const maxDuration = 300;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    id?: unknown;
    messages?: unknown;
  } | null;
  const validated = await safeValidateUIMessages({ messages: body?.messages });
  if (!validated.success)
    return Response.json({ error: "对话格式不对" }, { status: 400 });

  const prepared = prepareMessages(validated.data);
  if (!prepared.ok)
    return Response.json({ error: prepared.error }, { status: 400 });

  // 演示模式：本机开发时 CHAT_MOCK=1 用假模型（lib/chat/demo-model.ts），线上永远不用
  const demo =
    process.env.CHAT_MOCK === "1" && process.env.NODE_ENV !== "production"
      ? (await import("@/lib/chat/demo-model")).demoOptions()
      : undefined;

  const conversationId =
    typeof body?.id === "string" && body.id.length <= 64 ? body.id : "unknown";
  const date = appToday();

  return createUIMessageStreamResponse({
    stream: chatStream({
      conversationId,
      messages: prepared.messages,
      blocked: prepared.blocked,
      userText: prepared.userText,
      userMessages: prepared.userMessages,
      latest: prepared.latest,
      base: {
        user: {
          cardIds: initialSelectedCardIds,
          enrolledCampaignIds: initialEnrolledCampaignIds,
          usage: {},
        },
        library: { cards, campaigns, merchantNotes },
        fx: await fxFor(date),
        date,
      },
      options: demo,
    }),
  });
}
