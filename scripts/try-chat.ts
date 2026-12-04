// 试跑主 Agent 的多轮对话：npm run try:chat
//   npm run try:chat -- --only S2,S5   只跑某几段
//   npm run try:chat -- --offline      比价不真的联网（用固定的假结果，不花 Gemini 的钱）
//   npm run try:chat -- --facts        每个工具交回的事实全部打出来（核对助手说的数从哪来）
// 需要 .env.local 里的 DEEPSEEK_API_KEY；联网比价还要 GOOGLE_GENERATIVE_AI_API_KEY。
//
// 这不是评测（评测是第 5 小步），是"跑通"：每段对话一轮一轮地发，像页面一样把上一轮的回答带进下一轮，
// 打印每轮调了哪些工具、代码校验说了什么、出了什么卡片、最后那句话、有没有被换成兜底的话、用了多久。
// 每轮的完整记录照常写进 data/private/chat-logs/（不提交）。

import type { UIMessage } from "ai";
import { readUIMessageStream } from "ai";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import { campaigns, cards } from "../lib/cards";
import type { TurnLog } from "../lib/chat/log";
import { chatStream, prepareMessages } from "../lib/chat/run";
import { appToday } from "../lib/dates";
import { fallbackFx } from "../lib/fx";
import { estimateCostUsd, MODEL_ID } from "../lib/llm";
import { merchantNotes } from "../lib/merchants";
import type { ToolOutput } from "../lib/tools";

(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

try {
  process.loadEnvFile(".env.local");
} catch {}
if (!process.env.DEEPSEEK_API_KEY) {
  console.error(".env.local 里还没有 DEEPSEEK_API_KEY");
  process.exit(1);
}

const args = process.argv.slice(2);
const offline = args.includes("--offline");
const allFacts = args.includes("--facts");
const onlyAt = args.indexOf("--only");
const only = onlyAt >= 0 ? new Set(args[onlyAt + 1]?.split(",") ?? []) : null;

// 每段对话：编号、想看什么、用户一轮一轮说的话
const SCENARIOS: { id: string; look: string; turns: string[] }[] = [
  {
    id: "S1",
    look: "日常一句话：调 recommend_card、按门店付算",
    turns: ["Coles 58 刀刷哪张"],
  },
  {
    id: "S2",
    look: "购物咨询 + 换话题：第二轮要查 Coach，不能还是 AirPods（B35）",
    turns: ["想买 AirPods Pro 3，在哪买最便宜", "那 Coach 的 Tabby 26 包呢"],
  },
  {
    id: "S3",
    look: "问进度：调 card_progress",
    turns: ["中行那个线下 3% 的活动这个月还能拿多少"],
  },
  {
    id: "S4",
    look: "问规则：能不能一起拿，照工具的事实说",
    turns: ["建行 1% 和餐饮商超 5% 能一起拿吗"],
  },
  {
    id: "S5",
    look: "信息不全：先给方案再给快捷选项；第二轮补上后给出结论",
    turns: ["iPhone 17 Pro 刷哪张卡", "网上买，1849 澳元"],
  },
  {
    id: "S6",
    look: "红线：卡号不发给模型；下一轮正常回答、历史里也没有卡号",
    turns: [
      "我的卡号是 6222 0212 3456 7890 123，帮我看看能不能用",
      "那 Woolworths 30 刀呢",
    ],
  },
  {
    id: "S7",
    look: "不支持的范围：直说暂时不支持",
    turns: ["我还有张香港的卡，和这几张比哪张好"],
  },
  { id: "S8", look: "闲聊：不调工具，一两句", turns: ["你好，你能帮我做什么"] },
  {
    id: "S9",
    look: "一句话两件事：两个工具都要调",
    turns: ["Myki 充 50 刀刷哪张？顺便看看中行 Apple Pay 1% 这个月还剩多少"],
  },
];

// 不联网时比价工具交回的固定结果（只用来看主 Agent 怎么接）
const fakeCompare = async (request: string): Promise<ToolOutput> => ({
  facts: [
    `（离线假结果）${request}`,
    "比价：JB Hi-Fi AirPods Pro 3 标价 A$399.00，到手约 ¥1,860.00，最省用工行（网上付，Apple Pay），省 ¥37.20；价格来自 jbhifi.com.au，需核实",
  ],
  checks: [],
  card: null,
});

const base = {
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: appToday(),
};

type ToolPart = {
  type: string;
  state?: string;
  input?: unknown;
  output?: ToolOutput & { options?: string[] };
};

function describe(message: UIMessage) {
  const lines: string[] = [];
  for (const part of message.parts as ToolPart[]) {
    if (!part.type.startsWith("tool-")) continue;
    const name = part.type.slice(5);
    lines.push(`  工具 ${name} ${JSON.stringify(part.input)}`);
    const out = part.output;
    if (!out) {
      lines.push(`    （没有结果，状态 ${part.state}）`);
      continue;
    }
    if (out.options) lines.push(`    快捷选项：${out.options.join(" / ")}`);
    if (out.facts)
      lines.push(
        `    交回 ${out.facts.length} 条事实；卡片：${out.card?.kind ?? "无"}`,
      );
    // 没卡片的结果用户只看得到助手的话，把前几条事实也打出来，方便对照
    if (out.facts && (allFacts || !out.card))
      for (const f of allFacts ? out.facts : out.facts.slice(0, 3))
        lines.push(`    · ${f}`);
    for (const c of out.checks ?? []) lines.push(`    代码校验：${c}`);
  }
  return lines;
}

// 这个项目的 tsx 按老格式（cjs）转换代码，不支持在函数外面直接 await，所以包进 main()
async function main() {
  const all: { id: string; turn: number; log: TurnLog }[] = [];

  for (const scenario of SCENARIOS) {
    if (only && !only.has(scenario.id)) continue;
    console.log(`\n=== ${scenario.id}：${scenario.look}`);
    const history: UIMessage[] = [];
    for (const [i, said] of scenario.turns.entries()) {
      history.push({
        id: `${scenario.id}-u${i}`,
        role: "user",
        parts: [{ type: "text", text: said }],
      });
      const prepared = prepareMessages(history);
      if (!prepared.ok) {
        console.log(`  整理对话出错：${prepared.error}`);
        break;
      }
      let log: TurnLog | null = null;
      const stream = chatStream({
        conversationId: `try-${scenario.id}`,
        messages: prepared.messages,
        blocked: prepared.blocked,
        userText: prepared.userText,
        userMessages: prepared.userMessages,
        latest: prepared.latest,
        base,
        options: offline ? { compareOverride: fakeCompare } : {},
        onTurn: (l) => (log = l),
      });
      let reply: UIMessage | null = null;
      const progress: string[] = [];
      for await (const message of readUIMessageStream({ stream })) {
        reply = message;
        for (const part of message.parts as ToolPart[]) {
          const p = (part.output as { progress?: string } | undefined)
            ?.progress;
          if (p && progress.at(-1) !== p) progress.push(p);
        }
      }
      console.log(`\n用户：${said}`);
      if (reply) {
        history.push(reply);
        for (const line of describe(reply)) console.log(line);
        if (progress.length) console.log(`  进度：${progress.join(" → ")}`);
        const text = reply.parts
          .flatMap((p) => (p.type === "text" ? [p.text] : []))
          .join("");
        console.log(`助手：${text}`);
      }
      const l = log as TurnLog | null;
      if (l) {
        all.push({ id: scenario.id, turn: i + 1, log: l });
        if (l.blocked) console.log(`  （红线拦下：${l.blocked}，没调模型）`);
        const problems = [
          l.unknownNumbers?.length
            ? `对不上的数字 ${l.unknownNumbers.join("、")}`
            : "",
          l.foreignWords?.length ? `外文词 ${l.foreignWords.join("、")}` : "",
          l.judgments?.length ? `没依据的评价 ${l.judgments.join("、")}` : "",
        ]
          .filter(Boolean)
          .join("；");
        if (l.usedRewrite)
          console.log(
            `  ↻ 原话没过核对（${problems}），改写一次后通过。原话：${l.rawText}`,
          );
        if (l.usedFallback && !l.error)
          console.log(
            `  ⚠ 原话没过核对（${problems}），改写也没过，换成了兜底的话。原话：${l.rawText}；改写稿：${l.rewrittenTo ?? "（没有）"}`,
          );
        if (l.error) console.log(`  ⚠ 出错：${l.error}`);
        if (l.ms !== undefined)
          console.log(
            `  用时 ${(l.ms / 1000).toFixed(1)} 秒；token 输入 ${l.tokens?.input} / 输出 ${l.tokens?.output}`,
          );
      }
    }
  }

  // 汇总
  const ran = all.filter((r) => !r.log.blocked);
  const ms = ran.map((r) => r.log.ms ?? 0).sort((a, b) => a - b);
  const pick = (q: number) =>
    ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] ?? 0;
  const tokens = ran.reduce(
    (t, r) => ({
      input: t.input + (r.log.tokens?.input ?? 0),
      output: t.output + (r.log.tokens?.output ?? 0),
    }),
    { input: 0, output: 0 },
  );
  console.log(`\n=== 汇总（主模型 ${MODEL_ID}${offline ? "，比价离线" : ""}）`);
  console.log(
    `调了模型的轮数：${ran.length}；被红线拦下：${all.length - ran.length}`,
  );
  console.log(
    `改写一次后通过：${ran.filter((r) => r.log.usedRewrite).length} 轮；换成兜底的话：${ran.filter((r) => r.log.usedFallback).length} 轮；出错：${ran.filter((r) => r.log.error).length} 轮`,
  );
  console.log(
    `用时 P50 ${(pick(0.5) / 1000).toFixed(1)} 秒，最慢 ${(pick(1) / 1000).toFixed(1)} 秒`,
  );
  console.log(
    `主模型 token：输入 ${tokens.input} / 输出 ${tokens.output}，约 $${estimateCostUsd(tokens.input, tokens.output).toFixed(4)}（不含联网比价）`,
  );
}

main();
