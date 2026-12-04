// 联网比价接口：POST /api/agent，请求体 { "question": "想买 AirPods Pro 3，在哪买最便宜？" }（第 6b 步）。
// 页面在 /api/ask 回了"这是购物咨询"（agent: true）之后才调这里；方案卡已经先显示了，这里慢一点也不耽误。
// 返回一行一个 JSON 的流（NDJSON）：
//   {"type":"progress","text":"正在联网查各家的价格…"}   一开始马上发一条，之后每搜完一轮、每算完一家再发
//   {"type":"agent","answer":{…}}                        比价卡：数字全部由代码整理（lib/agent/build.ts）
//   {"type":"agent_failed","reply":"…"}                  超时、出错或被红线拦下：页面保留方案卡
// 隐私：不记录用户说的话；卡号、验证码在 runAgent() 里调模型之前就被拦下。日志只记耗时和结果数量。

import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "@/data/mock/cards";
import { runAgent } from "@/lib/agent/run";
import { campaigns, cards } from "@/lib/cards";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { merchantNotes } from "@/lib/merchants";

// Agent 自己最多跑 60 秒（lib/agent/model.ts），留出余量；Vercel 免费版函数最长 300 秒
export const maxDuration = 180; // 比价最多 150 秒（B42）

const MAX_LENGTH = 600; // 带上反问之前的问题，比 /api/ask 的单句长一些

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    question?: unknown;
  } | null;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > MAX_LENGTH)
    return Response.json({ error: "问题格式不对" }, { status: 400 });

  const date = appToday();
  const fx = await fxFor(date);
  const ctx = {
    // 示例用户（data/mock/cards.ts）；本月已用额度要等 M4 接数据库，现在按都没用算
    user: {
      cardIds: initialSelectedCardIds,
      enrolledCampaignIds: initialEnrolledCampaignIds,
      usage: {},
    },
    library: { cards, campaigns, merchantNotes },
    fx,
    date,
  };
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: object) =>
        controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      // 进度提示 1 秒内出现（PRD 指标）：一进来就先说在干什么
      send({ type: "progress", text: "正在联网查各家的价格…" });
      const run = await runAgent(question, ctx, {
        onProgress: (text) => send({ type: "progress", text }),
      });
      if (run.ok) {
        send({ type: "agent", answer: run.answer });
        console.log(
          "[Agent]",
          JSON.stringify({
            ms: run.ms,
            steps: run.steps,
            rows: run.answer.rows.length,
            unsourced: run.answer.unsourced.length,
            searches: run.searchQueries.length,
            usedTemplate: run.answer.usedTemplate,
            tokens: run.tokens,
          }),
        );
      } else {
        send({ type: "agent_failed", reply: run.reply });
        console.log(
          "[Agent]",
          JSON.stringify({ ms: run.ms, failed: run.reason }),
        );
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
