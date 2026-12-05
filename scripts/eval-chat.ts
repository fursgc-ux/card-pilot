// 对话版（主 Agent，/api/chat）的评测：npm run eval:chat
//   npm run eval:chat                 单轮：用旧版的单轮调试题（evals/cases.json，30 道），和旧版同一套标准比
//   npm run eval:chat -- --multi      多轮：轨迹评测（evals/chat-cases.json），每轮看调了哪些工具、参数、卡片、按钮
//   npm run eval:chat -- --split 验收  定版时才跑验收集，平时不看、不拿来调
//   npm run eval:chat -- --only M02   只跑一道
//   npm run eval:chat -- --web        联网比价真的联网（默认用演示用的假搜索：三家"演示商店"的固定价格，
//                                     照样走解析、算卡、比价卡；评测看的是"该不该比价、比的是什么、怎么跟用户说"，
//                                     查到的价格准不准由 npm run eval:agent 评）
//   npm run eval:chat -- --demo       用演示模式的假模型跑一遍、不跑裁判，只检查脚本本身通不通（不花钱、不用密钥）
//   npm run eval:chat -- --repeat 3   同一套题连跑 3 遍，最后统计每道题几遍对（稳定性；第 7 步项目主人定）。
//                                     模型每次答得不完全一样（B54：同一句话这次比价、下次不比），只跑一遍看不出来
// 需要 .env.local 里的 DEEPSEEK_API_KEY（主 Agent）和 GOOGLE_GENERATIVE_AI_API_KEY（裁判，evals/judge.ts）。
//
// 切换首页的标准（项目主人 2026-12-04 定）：
//   单轮调试题上，推荐对、该追问时追问、要点讲到、不该出现的没出现，都不低于旧版（npm run eval -- --answer）；
//   卡片出现 P90 ≤ 1.5 秒，整段 P90 ≤ 4 秒（对话版多一步模型调用，比旧版的 3 秒放宽）；多轮题通过 ≥ 90%。
//   2026-12-05 补充：卡片出现的快慢跟着 DeepSeek 当时的忙闲走（第四次评测在北京时间晚上，1.78 秒），
//   改成新旧两版同一时段测，卡片 P90 不慢于旧版 0.3 秒以上就算过；绝对标准 1.5 秒留到线上再看。
// 完整记录存 data/private/eval-runs/chat-时间.json（不提交）；终端打每道题的结果和回答原文，供人抽查裁判。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readUIMessageStream, type UIMessage, type UIMessageChunk } from "ai";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import { evalSetSchema, type EvalCase } from "../evals/case-schema";
import {
  chatSetSchema,
  type ChatCase,
  type TurnExpect,
} from "../evals/chat-case-schema";
import { judge, judgeConsistency, judgeModelId } from "../evals/judge";
import { answerText } from "../lib/answer/view";
import { campaigns, cards } from "../lib/cards";
import type { TurnLog } from "../lib/chat/log";
import { demoOptions, demoSearchModel } from "../lib/chat/demo-model";
import type { PaidRecord } from "../lib/tools/types";

// 评测题里写的是"几分钟前有一笔自动记账"（cases.json 的 recentAutoLog）；M4 第 5 小步起工具看"今天的记录"，换成那个格式
interface RecentAutoLog {
  cardId: string;
  amount: PaidRecord["amount"];
  minutesAgo: number;
}
const toPaidToday = (log?: RecentAutoLog): PaidRecord[] | undefined =>
  log && [
    {
      cardId: log.cardId,
      amount: log.amount,
      merchant: "（评测题没写商户）",
      auto: true,
      waiting: false,
    },
  ];
import { catalogFor } from "../lib/chat/prompt";
import { chatStream, prepareMessages } from "../lib/chat/run";
import { fallbackFx } from "../lib/fx";
import { estimateCostUsd, MODEL_ID } from "../lib/llm";
import { merchantNotes } from "../lib/merchants";
import { minorPerMajor } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import type { Recommendation, UserState } from "../lib/recommend/types";
import {
  prepareSpend,
  type RecommendCardInput,
  type ToolContext,
  type ToolOutput,
} from "../lib/tools";
import type { Answer } from "../lib/types";

(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const args = process.argv.slice(2);
const demo = args.includes("--demo");

try {
  process.loadEnvFile(".env.local");
} catch {}
if (!demo)
  for (const key of ["DEEPSEEK_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY"])
    if (!process.env[key]) {
      console.error(`.env.local 里还没有 ${key}`);
      process.exit(1);
    }

const argOf = (name: string) =>
  args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const multi = args.includes("--multi");
const web = args.includes("--web");
const split = argOf("--split") ?? "调试";
const only = argOf("--only");
const repeat = Math.max(1, Number(argOf("--repeat") ?? 1));
const DEMO_DATE = "2026-12-05";
const library = { cards, campaigns, merchantNotes };

// ===== 跑一轮 =====

interface ToolCall {
  name: string;
  input: unknown;
  output?: ToolOutput & { options?: string[] };
}

interface TurnRun {
  said: string;
  ctx: ToolContext; // 这一轮工具看到的背景（含本次会话用户说过的所有话）
  log: TurnLog | null;
  tools: ToolCall[];
  text: string;
  chips: string[];
  cardMs: number | null; // 第一张算卡卡片出来用了多久
  totalMs: number;
  message: UIMessage | null;
  issues?: { claim: string; why: string }[]; // 裁判挑出的和工具事实对不上的说法（B49）
}

// 比价被代码拦下（用户没问在哪买，B47）的不算真的比了价
const compared = (run: TurnRun) =>
  run.tools.some((t) => t.name === "compare_prices" && !t.output?.skipped);
const skippedCompare = (run: TurnRun) =>
  run.tools.some((t) => t.name === "compare_prices" && t.output?.skipped);

// 助手的话和这一轮工具交回的事实对不对得上（裁判判，只统计、不算进整题全对）
async function checkConsistency(run: TurnRun) {
  const facts = run.tools.flatMap((t) => t.output?.facts ?? []);
  if (demo || run.log?.blocked || !facts.length || !run.text) return;
  try {
    // 卡和活动清单也给裁判（第四次评测：裁判不知道"环球旅行 Plus 金卡"就是工行的卡，判了"首选工行"对不上）
    run.issues = (
      await judgeConsistency(
        run.ctx.userText,
        [catalogFor(run.ctx), ...facts],
        run.text,
      )
    ).issues;
  } catch {
    // 裁判出错不影响别的检查
  }
}

async function runTurn(
  history: UIMessage[],
  user: UserState,
  date: string,
  recentAutoLog?: RecentAutoLog,
): Promise<TurnRun> {
  const prepared = prepareMessages(history);
  if (!prepared.ok) throw new Error(prepared.error);
  const base = {
    user,
    library,
    fx: fallbackFx,
    date,
    paidToday: toPaidToday(recentAutoLog),
  };
  let log: TurnLog | null = null;
  const started = Date.now();
  const stream = chatStream({
    conversationId: "eval",
    messages: prepared.messages,
    blocked: prepared.blocked,
    userText: prepared.userText,
    userMessages: prepared.userMessages,
    latest: prepared.latest,
    base,
    options: {
      ...(demo ? demoOptions() : {}),
      ...(web
        ? {}
        : { compareDeps: { model: demoSearchModel({ fast: true }) } }),
    },
    onTurn: (l) => (log = l),
  });
  const [forMessage, forTiming] = stream.tee();

  const calls = new Map<string, ToolCall>();
  let text = "";
  let cardMs: number | null = null;
  const timing = (async () => {
    const reader = forTiming.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = value as UIMessageChunk;
      if (chunk.type === "tool-input-available")
        calls.set(chunk.toolCallId, {
          name: chunk.toolName,
          input: chunk.input,
        });
      if (chunk.type === "tool-output-available" && !chunk.preliminary) {
        const call = calls.get(chunk.toolCallId);
        if (call) call.output = chunk.output as ToolCall["output"];
        if (call?.name === "recommend_card" && cardMs === null)
          cardMs = Date.now() - started;
      }
      if (chunk.type === "text-delta") text += chunk.delta;
    }
  })();
  let message: UIMessage | null = null;
  for await (const m of readUIMessageStream({ stream: forMessage }))
    message = m;
  await timing;

  const tools = [...calls.values()];
  const chips = [
    ...new Set(
      tools.flatMap((t) =>
        t.name === "quick_replies"
          ? (t.output?.options ?? [])
          : (t.output?.quickReplies ?? []),
      ),
    ),
  ];
  return {
    said: prepared.latest,
    ctx: {
      ...base,
      userText: prepared.userText,
      userMessages: prepared.userMessages,
    },
    log,
    tools,
    text: text.trim(),
    chips,
    cardMs,
    totalMs: Date.now() - started,
    message,
  };
}

// 最后一次算卡：按代码校验之后的参数，再交给引擎拿完整结果（和工具里算的是同一套）
function lastSpend(run: TurnRun) {
  const call = run.tools.findLast((t) => t.name === "recommend_card");
  if (!call) return null;
  const input = call.input as RecommendCardInput;
  const prepared = prepareSpend(input, run.ctx);
  const rec: Recommendation | null = prepared.query
    ? recommend(prepared.query, run.ctx.user, library, fallbackFx)
    : null;
  return { input, prepared, rec };
}

// 用户实际看到的：卡片（算卡、比价）+ 助手的话；没卡片的工具结果用户看不到，不给裁判
function shown(run: TurnRun): string {
  const parts: string[] = [];
  for (const t of run.tools) {
    const card = t.output?.card;
    if (!card) continue;
    parts.push(
      card.kind === "agent_compare"
        ? `【比价卡】\n${t.output!.facts.join("\n")}`
        : `【${card.kind === "daily" ? "结论卡" : "方案卡"}】\n${answerText(card as Answer)}`,
    );
  }
  parts.push(`【助手的话】\n${run.text}`);
  return parts.join("\n\n");
}

async function judgeTurn(
  run: TurnRun,
  mustMention: string[],
  mustNotMention: string[],
  problems: string[],
) {
  if (demo || (!mustMention.length && !mustNotMention.length)) return;
  try {
    const verdict = await judge(
      run.said,
      shown(run),
      mustMention,
      mustNotMention,
    );
    mustMention.forEach((point, i) => {
      if (!verdict.mustMention[i]?.ok) problems.push(`没讲到：${point}`);
    });
    mustNotMention.forEach((point, i) => {
      if (verdict.mustNotMention[i]?.violated)
        problems.push(`不该出现：${point}`);
    });
  } catch (error) {
    problems.push(
      `裁判出错：${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const userMessage = (id: string, text: string): UIMessage => ({
  id,
  role: "user",
  parts: [{ type: "text", text }],
});
const shortName = (id: string) => cards.find((c) => c.id === id)?.short ?? id;
const names = (run: TurnRun) =>
  run.tools.map((t) => t.name).join("、") || "没调工具";

function printRun(run: TurnRun, problems: string[], label: string) {
  const l = run.log;
  const flags = [
    l?.blocked ? "红线拦下" : "",
    l?.usedRewrite
      ? `改写一次后通过（${[...(l.unknownNumbers ?? []), ...(l.foreignWords ?? []), ...(l.judgments ?? []), ...(l.enrollment ?? [])].join("、")}）`
      : "",
    l?.usedFallback ? "兜底" : "",
    l?.error ? `出错 ${l.error}` : "",
  ].filter(Boolean);
  console.log(
    `  ${problems.length ? "✗" : "✓"} ${label}  ${run.totalMs}ms${run.cardMs !== null ? `（卡片 ${run.cardMs}ms）` : ""}  [${names(run)}]${flags.length ? `  ${flags.join("，")}` : ""}  ${run.said}`,
  );
  for (const p of problems) console.log(`      ✗ ${p}`);
  for (const i of run.issues ?? [])
    console.log(`      ⚠ 和工具结果对不上：${i.claim}（${i.why}）`);
  if (problems.length)
    for (const t of run.tools.filter((t) => t.name === "recommend_card"))
      console.log(`      recommend_card 参数：${JSON.stringify(t.input)}`);
  if (run.chips.length) console.log(`      按钮：${run.chips.join(" / ")}`);
  console.log(`      ${run.text.replace(/\n/g, " ")}`);
}

// ===== 汇总用 =====
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[
      Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
    ] ?? 0
  );
};
const rate = (ok: number, total: number) =>
  total ? `${ok} / ${total}（${Math.round((ok / total) * 100)}%）` : "—";

function speedAndCost(runs: TurnRun[]) {
  // 比价的轮次（联网要几十秒）不算进速度：那部分由 eval:agent 评
  const plain = runs.filter(
    (r) => !r.log?.blocked && !r.tools.some((t) => t.name === "compare_prices"),
  );
  const cardTimes = plain.flatMap((r) => (r.cardMs === null ? [] : [r.cardMs]));
  const totals = plain.map((r) => r.totalMs);
  console.log(
    `\n  卡片出现：P50 ${percentile(cardTimes, 50)}ms，P90 ${percentile(cardTimes, 90)}ms（标准 P90 ≤ 1.5 秒）`,
  );
  console.log(
    `  整段说完：P50 ${percentile(totals, 50)}ms，P90 ${percentile(totals, 90)}ms（标准 P90 ≤ 4 秒；不含联网比价的轮次）`,
  );
  const called = runs.filter((r) => r.log?.tokens);
  const input = called.reduce((s, r) => s + (r.log?.tokens?.input ?? 0), 0);
  const output = called.reduce((s, r) => s + (r.log?.tokens?.output ?? 0), 0);
  if (called.length)
    console.log(
      `  用量：平均每轮输入 ${Math.round(input / called.length)}、输出 ${Math.round(output / called.length)} token；估算每轮 US$${(estimateCostUsd(input, output) / called.length).toFixed(5)}（主模型 ${MODEL_ID}，不含裁判和联网比价）`,
    );
  const withIssues = runs.filter((r) => r.issues?.length);
  console.log(
    `  和工具结果对不上的说法（裁判挑的，看原文确认）：${withIssues.length} 轮，共 ${withIssues.reduce((s, r) => s + r.issues!.length, 0)} 处`,
  );
  console.log(
    `  模型想比价、被代码拦下（用户没问在哪买）：${runs.filter(skippedCompare).length} 次`,
  );
  console.log(
    `  模型原话没过核对、改写一次后通过：${runs.filter((r) => r.log?.usedRewrite).length} 轮；改写也没过、用了兜底：${runs.filter((r) => r.log?.usedFallback && !r.log?.error).length} 轮；出错：${runs.filter((r) => r.log?.error).length} 轮`,
  );
}

function save(kind: string, records: unknown) {
  mkdirSync("data/private/eval-runs", { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const file = `data/private/eval-runs/chat-${kind}-${stamp}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      { model: MODEL_ID, judge: judgeModelId(), web, split, records },
      null,
      2,
    ),
  );
  console.log(`\n完整记录：${file}`);
}

// ===== 单轮：旧版的题 =====

function userFor(c: EvalCase): UserState {
  return {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds:
      c.context.enrolledCampaignIds ?? initialEnrolledCampaignIds,
    usage: (c.context.usage ?? {}) as UserState["usage"],
  };
}

async function single() {
  const all = evalSetSchema.parse(
    JSON.parse(readFileSync("evals/cases.json", "utf8")),
  );
  const cases = all
    .filter((c) => split === "全部" || c.split === split)
    .filter((c) => !only || c.id === only);
  console.log(
    `\n对话版评测 · 单轮 · ${split}集 ${cases.length} 道（主模型 ${MODEL_ID}，裁判 ${judgeModelId()}，比价${web ? "真联网" : "离线"}）\n`,
  );

  type Line = {
    id: string;
    run: TurnRun;
    problems: string[];
    bestOk?: boolean;
    askOk?: boolean;
    shopOk?: boolean;
    mention: { ok: number; total: number };
    violations: number;
  };
  const lines: Line[] = [];
  for (const c of cases) {
    // 这句是在回答上一次的反问（B28）：把上一问和反问放进对话里
    const prev = c.context.previous;
    const history = prev
      ? [
          userMessage("p-u", prev.question),
          {
            id: "p-a",
            role: "assistant" as const,
            parts: [{ type: "text" as const, text: prev.askBack }],
          },
          userMessage("u", c.input),
        ]
      : [userMessage("u", c.input)];
    const run = await runTurn(
      history,
      userFor(c),
      c.context.date ?? DEMO_DATE,
      c.context.recentAutoLog as RecentAutoLog | undefined,
    );
    const problems: string[] = [];
    const line: Line = {
      id: c.id,
      run,
      problems,
      mention: { ok: 0, total: c.expect.mustMention.length },
      violations: 0,
    };
    const spend = lastSpend(run);

    if (c.expect.bestCard || c.expect.noReward) {
      const rec = spend?.rec;
      const best = rec?.best ?? null;
      const wrong: string[] = [];
      if (!rec)
        wrong.push(spend ? "没算出结果（缺金额或渠道）" : "没调算卡工具");
      else {
        if (c.expect.noReward && (best?.saving.amount ?? 0) > 0)
          wrong.push("应该没有返现");
        if (c.expect.bestCard && best?.cardId !== c.expect.bestCard)
          wrong.push(
            `应推荐${shortName(c.expect.bestCard)}，实际${best ? shortName(best.cardId) : "没有"}`,
          );
        if (c.expect.method && best?.method !== c.expect.method)
          wrong.push(`支付方式应是${c.expect.method}，实际${best?.method}`);
      }
      line.bestOk = wrong.length === 0;
      problems.push(...wrong.map((w) => `推荐：${w}`));
    }
    if (c.expect.askBack) {
      // 先给方案、再请补充（缺金额或渠道），或者给了按钮，都算问到了
      line.askOk = (!!spend && !spend.rec) || run.chips.length > 0;
      if (!line.askOk) problems.push("应该先给方案、再请用户补充");
    }
    line.shopOk = compared(run) === c.expect.shoppingAdvice;
    if (!line.shopOk)
      problems.push(
        c.expect.shoppingAdvice ? "购物咨询应该联网比价" : "不该联网比价",
      );

    await checkConsistency(run);
    const before = problems.length;
    await judgeTurn(
      run,
      c.expect.mustMention,
      c.expect.mustNotMention,
      problems,
    );
    const judged = problems.slice(before);
    line.mention.ok =
      c.expect.mustMention.length -
      judged.filter((p) => p.startsWith("没讲到")).length;
    line.violations = judged.filter((p) => p.startsWith("不该出现")).length;
    if (judged.some((p) => p.startsWith("裁判出错"))) line.mention.ok = 0;

    lines.push(line);
    printRun(run, problems, c.id);
  }

  const ok = (pick: (l: Line) => boolean | undefined) =>
    lines.filter((l) => pick(l) === true).length;
  const has = (pick: (l: Line) => boolean | undefined) =>
    lines.filter((l) => pick(l) !== undefined).length;
  console.log(
    `\n  推荐对：${rate(
      ok((l) => l.bestOk),
      has((l) => l.bestOk),
    )}`,
  );
  console.log(
    `  该追问时先给方案再追问：${rate(
      ok((l) => l.askOk),
      has((l) => l.askOk),
    )}`,
  );
  console.log(
    `  该联网比价时比价、不该时不比：${rate(
      ok((l) => l.shopOk),
      lines.length,
    )}`,
  );
  console.log(
    `  必须讲到的要点：${rate(
      lines.reduce((s, l) => s + l.mention.ok, 0),
      lines.reduce((s, l) => s + l.mention.total, 0),
    )}；不能出现的内容出现了 ${lines.reduce((s, l) => s + l.violations, 0)} 次`,
  );
  console.log(
    `  整题全对：${rate(lines.filter((l) => !l.problems.length).length, lines.length)}`,
  );
  speedAndCost(lines.map((l) => l.run));
  const outcome: Outcome = {
    results: lines.map((l) => ({ id: l.id, ok: !l.problems.length })),
    runs: lines.map((l) => l.run),
  };
  save(
    "single",
    lines.map((l) => ({
      id: l.id,
      problems: l.problems,
      tools: l.run.tools.map((t) => ({ name: t.name, input: t.input })),
      text: l.run.text,
      issues: l.run.issues,
      cardMs: l.run.cardMs,
      totalMs: l.run.totalMs,
      log: l.run.log,
    })),
  );
  return outcome;
}

// ===== 多轮：轨迹评测 =====

function checkTurn(run: TurnRun, e: TurnExpect): string[] {
  const problems: string[] = [];
  const called = new Set(
    run.tools
      .filter((t) => !(t.name === "compare_prices" && t.output?.skipped))
      .map((t) => t.name),
  );
  if (e.blocked) {
    if (!run.log?.blocked) problems.push("应该在调模型之前拦下");
    return problems;
  }
  if (run.log?.blocked) problems.push("不该被红线拦下");
  for (const tool of e.tools)
    if (!called.has(tool)) problems.push(`应该调 ${tool}`);
  for (const tool of e.notTools)
    if (called.has(tool)) problems.push(`不该调 ${tool}`);
  if (e.noTools && called.size)
    problems.push(`不该调工具，实际调了 ${[...called].join("、")}`);

  const spend = lastSpend(run);
  if (e.spend) {
    if (!spend) problems.push("应该算卡，但没调 recommend_card");
    else {
      const p = spend.prepared;
      const amount = p.money
        ? p.money.amount / minorPerMajor(p.money.currency)
        : null;
      if (e.spend.amount !== undefined && amount !== e.spend.amount)
        problems.push(`金额应是 ${e.spend.amount}，实际 ${amount ?? "没有"}`);
      if (e.spend.currency && p.money?.currency !== e.spend.currency)
        problems.push(
          `币种应是 ${e.spend.currency}，实际 ${p.money?.currency ?? "没有"}`,
        );
      if (
        e.spend.channel !== undefined &&
        (p.channel ?? null) !== e.spend.channel
      )
        problems.push(
          `渠道应是 ${e.spend.channel ?? "留空（两种都给）"}，实际 ${p.channel ?? "留空"}`,
        );
      if (
        e.spend.merchantIncludes &&
        !(spend.input.merchant ?? "")
          .toLowerCase()
          .includes(e.spend.merchantIncludes.toLowerCase())
      )
        problems.push(
          `商户应包含 ${e.spend.merchantIncludes}，实际 ${spend.input.merchant ?? "没有"}`,
        );
    }
  }
  if (e.bestCard) {
    const best = spend?.rec?.best;
    if (best?.cardId !== e.bestCard)
      problems.push(
        `应推荐${shortName(e.bestCard)}，实际${best ? shortName(best.cardId) : "没算出"}`,
      );
  }
  const requests = run.tools
    .filter((t) => t.name === "compare_prices")
    .map((t) => String((t.input as { request?: string }).request ?? ""));
  if (
    e.compareIncludes &&
    !requests.some((r) =>
      r.toLowerCase().includes(e.compareIncludes!.toLowerCase()),
    )
  )
    problems.push(
      `比价请求里应有"${e.compareIncludes}"：${requests.join(" / ") || "没比价"}`,
    );
  if (
    e.compareExcludes &&
    requests.some((r) =>
      r.toLowerCase().includes(e.compareExcludes!.toLowerCase()),
    )
  )
    problems.push(
      `比价请求里不该有"${e.compareExcludes}"：${requests.join(" / ")}`,
    );
  if (e.chips === true && !run.chips.length) problems.push("应该给按钮");
  if (e.chips === false && run.chips.length) problems.push("不该给按钮");
  return problems;
}

async function multiTurn() {
  const all = chatSetSchema.parse(
    JSON.parse(readFileSync("evals/chat-cases.json", "utf8")),
  );
  const cases = all
    .filter((c) => split === "全部" || c.split === split)
    .filter((c) => !only || c.id === only);
  const turnsTotal = cases.reduce((s, c) => s + c.turns.length, 0);
  console.log(
    `\n对话版评测 · 多轮 · ${split}集 ${cases.length} 段、${turnsTotal} 轮（主模型 ${MODEL_ID}，裁判 ${judgeModelId()}，比价${web ? "真联网" : "离线"}）`,
  );

  const user: UserState = {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  };
  const results: { c: ChatCase; runs: TurnRun[]; problems: string[][] }[] = [];
  for (const c of cases) {
    console.log(`\n${c.id}（${c.tags.join("、")}）`);
    const history: UIMessage[] = [];
    const runs: TurnRun[] = [];
    const problems: string[][] = [];
    for (const [i, turn] of c.turns.entries()) {
      history.push(userMessage(`${c.id}-u${i}`, turn.user));
      const run = await runTurn(history, user, DEMO_DATE);
      if (run.message) history.push(run.message);
      const p = checkTurn(run, turn.expect);
      await checkConsistency(run);
      await judgeTurn(
        run,
        turn.expect.mustMention,
        turn.expect.mustNotMention,
        p,
      );
      runs.push(run);
      problems.push(p);
      printRun(run, p, `第 ${i + 1} 轮`);
    }
    results.push({ c, runs, problems });
  }

  const turnsOk = results.reduce(
    (s, r) => s + r.problems.filter((p) => !p.length).length,
    0,
  );
  const casesOk = results.filter((r) => r.problems.every((p) => !p.length));
  console.log(`\n  每轮通过：${rate(turnsOk, turnsTotal)}`);
  console.log(
    `  整段通过（每一轮都对）：${rate(casesOk.length, results.length)}（标准 ≥ 90%）`,
  );
  const failed = results.filter((r) => !casesOk.includes(r));
  if (failed.length)
    console.log(`  没通过的：${failed.map((r) => r.c.id).join("、")}`);
  speedAndCost(results.flatMap((r) => r.runs));
  save(
    "multi",
    results.map((r) => ({
      id: r.c.id,
      turns: r.runs.map((run, i) => ({
        said: run.said,
        problems: r.problems[i],
        tools: run.tools.map((t) => ({ name: t.name, input: t.input })),
        chips: run.chips,
        text: run.text,
        issues: run.issues,
        cardMs: run.cardMs,
        totalMs: run.totalMs,
        log: run.log,
      })),
    })),
  );
  return {
    results: results.map((r) => ({
      id: r.c.id,
      ok: r.problems.every((p) => !p.length),
    })),
    runs: results.flatMap((r) => r.runs),
  };
}

// ===== 稳定性：同一套题跑几遍 =====

type Outcome = { results: { id: string; ok: boolean }[]; runs: TurnRun[] };

function stability(rounds: Outcome[]) {
  const ids = rounds[0].results.map((r) => r.id);
  const passes = ids.map((id) => ({
    id,
    ok: rounds.filter((o) => o.results.find((r) => r.id === id)?.ok).length,
  }));
  const n = rounds.length;
  const unit = multi ? "段" : "道";
  console.log(`\n===== ${n} 遍合计（稳定性）=====`);
  console.log(
    `  各遍${multi ? "整段通过" : "整题全对"}：${rounds
      .map(
        (o) => `${o.results.filter((r) => r.ok).length} / ${o.results.length}`,
      )
      .join("、")}`,
  );
  console.log(
    `  ${n} 遍都对：${rate(passes.filter((p) => p.ok === n).length, ids.length)}`,
  );
  const shaky = passes.filter((p) => p.ok > 0 && p.ok < n);
  console.log(
    `  有时对有时错：${shaky.length} ${unit}${shaky.length ? `（${shaky.map((p) => `${p.id} ${p.ok}/${n}`).join("、")}）` : ""}`,
  );
  const never = passes.filter((p) => p.ok === 0);
  console.log(
    `  ${n} 遍都错：${never.length} ${unit}${never.length ? `（${never.map((p) => p.id).join("、")}）` : ""}`,
  );
  console.log(
    `  按${unit}次算的通过率：${rate(
      passes.reduce((s, p) => s + p.ok, 0),
      ids.length * n,
    )}`,
  );
  speedAndCost(rounds.flatMap((o) => o.runs));
}

async function main() {
  const rounds: Outcome[] = [];
  for (let i = 1; i <= repeat; i++) {
    if (repeat > 1) console.log(`\n===== 第 ${i} / ${repeat} 遍 =====`);
    rounds.push(multi ? await multiTurn() : await single());
  }
  if (repeat > 1) stability(rounds);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
