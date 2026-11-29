// 问答接口：POST /api/ask，请求体 { "text": "Coles 58 刀刷哪张" }；
// 回答反问时再带上 "previous": { "question": 原来的问题, "askBack": 反问 }（B28）。
// 返回一行一个 JSON 的流（NDJSON），分两次发（第 5 步选型 B）：
//   {"type":"card","card":{…}}   卡片一生成就发：日常是结论卡（省得到钱时才有），大额是方案卡，信息不全是"先看看"方案卡；数字全部由代码生成
//   {"type":"final","kind":"推荐","text":"…","usedTemplate":false,"ms":{…}}   模型写完解释、数字核对完再发
// 解释整段核对完才发，没核对过的数字不会出现在用户面前。
// 用户是示例用户（data/mock/cards.ts 的三张卡和报名情况）；本月已用额度要等 M4 接数据库，现在按都没用算。
// 隐私：不记录用户说的话；卡号、验证码在 ask() 里调模型之前就被拦下。

import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "@/data/mock/cards";
import { ask } from "@/lib/ask";
import { campaigns, cards } from "@/lib/cards";
import { merchantNotes } from "@/lib/merchants";
import { appToday, melbourneToday } from "@/lib/dates";
import { fetchFxRates, type FxTable } from "@/lib/fx";

const MAX_LENGTH = 300; // 一句话够用了；太长的输入多半不是在问刷哪张卡，也会拖慢、变贵

// 汇率一天只取一次，同一天的提问共用，省下每次查汇率的时间（最慢要等 3 秒超时）。
// 取失败退回备用汇率时不缓存，下一次提问再试
let fxCache: { date: string; table: FxTable } | null = null;
async function fxFor(date: string): Promise<FxTable> {
  if (fxCache?.date === date) return fxCache.table;
  const table = await fetchFxRates(date, melbourneToday());
  if (!table.isFallback) fxCache = { date, table };
  return table;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    text?: unknown;
    previous?: unknown;
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text)
    return Response.json({ error: "请输入要问的问题" }, { status: 400 });
  if (text.length > MAX_LENGTH)
    return Response.json(
      { error: `问题太长了，请控制在 ${MAX_LENGTH} 字以内` },
      { status: 400 },
    );

  // 用户在回答反问时，页面会带上原来的问题和反问（B28）；格式不对就当作没有
  const previous =
    typeof body?.previous === "object" && body.previous !== null
      ? (body.previous as { question?: unknown; askBack?: unknown })
      : null;
  const context =
    previous &&
    typeof previous.question === "string" &&
    typeof previous.askBack === "string" &&
    previous.question.length <= MAX_LENGTH * 2 &&
    previous.askBack.length <= MAX_LENGTH
      ? { question: previous.question, askBack: previous.askBack }
      : undefined;

  const date = appToday();
  const fx = await fxFor(date);
  const library = { cards, campaigns, merchantNotes };
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) =>
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      try {
        const result = await ask(
          text,
          {
            user: {
              cardIds: initialSelectedCardIds,
              enrolledCampaignIds: initialEnrolledCampaignIds,
              usage: {},
            },
            library,
            date,
            fx,
            previous: context,
          },
          {},
          {
            // 卡片（结论卡 / 方案卡）由 ask() 生成，一出来就先发给页面
            onCard: (card) => send({ type: "card", card }),
          },
        );
        send({
          type: "final",
          kind: result.kind,
          text: result.text,
          usedTemplate: result.usedTemplate ?? false,
          ms: result.ms,
        });
      } catch {
        send({
          type: "final",
          kind: "出错",
          text: "这次出了点问题，稍后再试一次。",
        });
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
