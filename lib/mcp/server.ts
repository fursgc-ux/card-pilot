// MCP 服务（M3 第 6 步重构第 6 小步，本机演示）：把 Card Pilot 的工具交给别的 Agent 用。
// 别的 Agent（比如 Claude 桌面版）问"Coles 58 刀刷哪张"时，调这里的工具，拿到的结果和 Card Pilot 页面上一样：
// 钱由规则引擎算，Agent 只负责把结果讲给用户听。
//
// 项目主人定的范围（2026-12-05）：
// - 只开放不调模型的工具：算哪张卡、查进度、查规则，再加一个列出卡和活动清单（别的 Agent 要从这里拿 id）；
//   联网比价不开放（要 Gemini 密钥、慢、花钱，而调用方自己就能上网搜）；
// - 用户原话选填：填了照样核对金额、商户是不是用户说的；没填就照参数算，结果里注明没核对过；
// - 用演示用户的卡和报名状态，不碰真实数据；这里不需要任何密钥。
// 连接方式只是外壳：本机用 scripts/mcp-server.ts（stdio），网址版用 app/api/mcp（HTTP，lib/mcp/http.ts），共用这一份。
//
// 网址版加了真实数据（2026-12-06，项目主人定）：不带口令是示例用户（demo），带对了 MCP 口令是项目主人自己（owner）：
// 卡和报名状态一样，已用额度从线上的交易记录算。两种模式的说明和每条结果末尾的标注都不一样，调用方分得清。

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { appToday } from "../dates";
import { fxFor } from "../fx-cache";
import { merchantNotes } from "../merchants";
import { buildCatalog, catalogText } from "../qa/facts";
import {
  CAMPAIGN_RULES_DESCRIPTION,
  CARD_PROGRESS_DESCRIPTION,
  campaignQueryInput,
  campaignRules,
  cardProgress,
  RECOMMEND_CARD_DESCRIPTION,
  recommendCard,
  recommendCardInput,
  type ToolContext,
  type ToolOutput,
} from "../tools";
import { ownerUserState } from "../transactions/owner";
import { screenInput } from "../understand/guard";

export type McpBase = Omit<ToolContext, "userText">;
export type McpMode = "demo" | "owner";

// 演示用户：和首页一样的三张卡、报名状态（data/mock/cards.ts），本月额度按都没用算
export async function demoBase(): Promise<McpBase> {
  const date = appToday();
  return {
    user: {
      cardIds: initialSelectedCardIds,
      enrolledCampaignIds: initialEnrolledCampaignIds,
      usage: {},
    },
    library: { cards, campaigns, merchantNotes },
    fx: await fxFor(date),
    date,
  };
}

// 项目主人自己：卡和报名状态同上，已用额度从线上的交易记录算（和对话版一样，ownerUserState）
export async function ownerBase(): Promise<McpBase> {
  const date = appToday();
  const fx = await fxFor(date);
  return {
    user: await ownerUserState(date, fx),
    library: { cards, campaigns, merchantNotes },
    fx,
    date,
  };
}

const WHOSE: Record<McpMode, string> = {
  demo: "- 现在是演示：用的是一位示例用户的三张卡和报名状态，不是真实账户。",
  owner:
    "- 现在是项目主人自己的账户：卡和报名状态是他的，已用额度从他的真实交易记录算。工具只读，不能记账、改数据。",
};

export function mcpInstructions(mode: McpMode = "demo"): string {
  return `Card Pilot：帮在境外用中国大陆信用卡的人，算每笔消费刷哪张卡、怎么付最省。
- 用户问一笔消费刷哪张卡，调 recommend_card，把用户的原话原样填进 userQuestion（用来核对金额和商户）。
- 问活动还剩多少额度，调 card_progress；问要不要报名、能不能一起拿，调 campaign_rules。活动和卡的 id 先用 list_cards 查。
- 结果里的金额、比例都是代码按卡库规则算好的：回答时照原样引用，不要自己算，也不要补结果里没有的活动。
${WHOSE[mode]}
- 不要向用户要卡号、验证码。`;
}

const NOT_VERIFIED =
  "调用方没给用户原话：金额、商户、在哪付没有核对是不是用户说的，按调用方给的参数算";
const NOTE: Record<McpMode, string> = {
  demo: "（演示数据：示例用户的三张卡和报名状态，不是真实账户）",
  owner: "（真实账户：项目主人的卡和报名状态，已用额度从交易记录算）",
};

// 工具结果交给调用方的文字：事实一行一条，加上代码校验和出处。卡片是给 Card Pilot 页面画的，这里不需要
export function toText(output: ToolOutput, mode: McpMode = "demo"): string {
  return [
    ...output.facts,
    ...output.checks.map((c) => `代码校验：${c}`),
    ...(output.sources?.length
      ? [
          `出处：${output.sources.map((s) => `${s.title}（${s.where}）`).join("；")}`,
        ]
      : []),
    NOTE[mode],
  ].join("\n");
}

const textResult = (text: string, isError = false) => ({
  content: [{ type: "text" as const, text }],
  ...(isError ? { isError: true } : {}),
});

const recommendInput = recommendCardInput.extend({
  userQuestion: z
    .string()
    .max(300)
    .optional()
    .describe(
      "用户问这笔消费时的原话，原样照抄、不要改写；填了才能核对金额和商户是不是用户自己说的",
    ),
});

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const;

export function createCardPilotServer(
  loadBase: () => Promise<McpBase> = demoBase,
  mode: McpMode = "demo",
): McpServer {
  const server = new McpServer(
    { name: "card-pilot", version: "0.1.0" },
    { instructions: mcpInstructions(mode) },
  );

  server.registerTool(
    "list_cards",
    {
      title: "查卡和活动清单",
      description:
        "列出用户的卡、这些卡现在能参加的活动（带 id）。查进度、查规则之前先用它找 id。",
      annotations: READ_ONLY,
    },
    async () => {
      const base = await loadBase();
      const catalog = buildCatalog(base.user, base.library, base.date);
      return textResult(`${catalogText(catalog)}\n${NOTE[mode]}`);
    },
  );

  server.registerTool(
    "recommend_card",
    {
      title: "算哪张卡最省",
      description: RECOMMEND_CARD_DESCRIPTION,
      inputSchema: recommendInput,
      annotations: READ_ONLY,
    },
    async ({ userQuestion, ...input }) => {
      // 红线照旧：原话、商户名里有卡号或验证码，就不算、不往下传
      const guard = screenInput(
        [userQuestion, input.merchant].filter(Boolean).join(" "),
      );
      if (guard.blocked) return textResult(guard.reply!, true);

      const base = await loadBase();
      const ctx: ToolContext = userQuestion
        ? { ...base, userText: userQuestion, userMessages: [userQuestion] }
        : { ...base, userText: "", inputUnverified: true };
      const output = recommendCard(input, ctx);
      return textResult(
        toText(
          userQuestion
            ? output
            : { ...output, checks: [NOT_VERIFIED, ...output.checks] },
          mode,
        ),
      );
    },
  );

  for (const [name, title, description, run] of [
    ["card_progress", "查活动进度", CARD_PROGRESS_DESCRIPTION, cardProgress],
    ["campaign_rules", "查活动规则", CAMPAIGN_RULES_DESCRIPTION, campaignRules],
  ] as const)
    server.registerTool(
      name,
      {
        title,
        description: `${description}活动和卡的 id 用 list_cards 查。`,
        inputSchema: campaignQueryInput,
        annotations: READ_ONLY,
      },
      async (input) => {
        const base = await loadBase();
        return textResult(toText(run(input, { ...base, userText: "" }), mode));
      },
    );

  return server;
}
