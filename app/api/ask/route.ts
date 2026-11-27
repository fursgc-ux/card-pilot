// 问答接口：POST /api/ask，请求体 { "text": "Coles 58 刀刷哪张" }，返回 AskResult。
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
  } | null;
  const text = typeof body?.text === "string" ? body.text.trim() : "";
  if (!text)
    return Response.json({ error: "请输入要问的问题" }, { status: 400 });
  if (text.length > MAX_LENGTH)
    return Response.json(
      { error: `问题太长了，请控制在 ${MAX_LENGTH} 字以内` },
      { status: 400 },
    );

  const date = appToday();
  const fx = await fxFor(date);
  const result = await ask(text, {
    user: {
      cardIds: initialSelectedCardIds,
      enrolledCampaignIds: initialEnrolledCampaignIds,
      usage: {},
    },
    library: { cards, campaigns, merchantNotes },
    date,
    fx,
  });
  return Response.json(result);
}
