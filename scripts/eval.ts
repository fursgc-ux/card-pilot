// 跑评测集：npm run eval（默认只跑调试集）
//   npm run eval -- --split 验收   定版时才跑验收集，平时不看、不拿来调
//   npm run eval -- --split 全部
//   npm run eval -- --model        加跑第二层：真的调用大模型（需要 .env.local 里的 DEEPSEEK_API_KEY）
//
// 评测分三层：
//   1. 推荐：把标准答案里的字段直接交给规则引擎，看推荐的卡对不对（不经过模型）
//   2. 理解：模型判断的意图、抽出的字段、时态，和标准答案比；再把模型抽的字段交给引擎，看推荐对不对
//   3. 回答：回答里的数字是否都来自引擎、必须讲的点讲没讲、不能讲的有没有讲（第 4 步）
// 汇率固定用备用汇率，保证每次跑的结果一样。

import { readFileSync } from "node:fs";
import { campaigns, cards } from "../lib/cards";
import { fallbackFx } from "../lib/fx";
import { estimateCostUsd, MODEL_ID } from "../lib/llm";
import { CURRENCIES, formatMoney, type Currency } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import type { SpendQuery } from "../lib/recommend/types";
import {
  resolveTense,
  toMoney,
  toSpendQuery,
  type RecentAutoLog,
} from "../lib/understand/to-query";
import { understand } from "../lib/understand/understand";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import { evalSetSchema, type EvalCase } from "../evals/case-schema";

// AI SDK 每道题都会提醒一次"DeepSeek 的 JSON 格式要求是写进提示词的"，已知且不影响结果，关掉免得刷屏
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

const DEMO_DATE = "2026-12-05";
const SUPPORTED: readonly string[] = CURRENCIES;

const args = process.argv.slice(2);
const splitArg = args.includes("--split")
  ? args[args.indexOf("--split") + 1]
  : "调试";
if (!["调试", "验收", "全部"].includes(splitArg)) {
  console.error("--split 只能是 调试、验收、全部");
  process.exit(1);
}
const withModel = args.includes("--model");
if (withModel) {
  try {
    process.loadEnvFile(".env.local");
  } catch {}
  if (!process.env.DEEPSEEK_API_KEY) {
    console.error(
      "没找到 DEEPSEEK_API_KEY：请在 .env.local 里写上 DEEPSEEK_API_KEY=你的密钥",
    );
    process.exit(1);
  }
}

// ===== 读题并检查 =====
const parsed = evalSetSchema.safeParse(
  JSON.parse(readFileSync("evals/cases.json", "utf8")),
);
if (!parsed.success) {
  console.error("评测题格式有错：");
  for (const issue of parsed.error.issues)
    console.error(`  ${issue.path.join(".")}：${issue.message}`);
  process.exit(1);
}
const allCases = parsed.data;

// 标准答案里写的卡、活动必须在卡库里真实存在
const cardIds = new Set(cards.map((c) => c.id));
const campaignIds = new Set(campaigns.map((c) => c.id));
const refErrors: string[] = [];
for (const c of allCases) {
  for (const id of [c.expect.bestCard, c.context.recentAutoLog?.cardId].filter(
    Boolean,
  ) as string[]) {
    if (!cardIds.has(id)) refErrors.push(`${c.id}：卡 ${id} 不在卡库里`);
  }
  for (const id of [
    ...(c.context.enrolledCampaignIds ?? []),
    ...Object.keys(c.context.usage ?? {}),
  ]) {
    if (!campaignIds.has(id.split(":")[0]))
      refErrors.push(`${c.id}：活动 ${id} 不在卡库里`);
  }
}
if (refErrors.length) {
  console.error("评测题引用有错：\n  " + refErrors.join("\n  "));
  process.exit(1);
}

const cases = allCases.filter(
  (c) => splitArg === "全部" || c.split === splitArg,
);
const shortName = (id: string) => cards.find((c) => c.id === id)?.short ?? id;

// 把一笔消费交给引擎，按题目的背景（报名、额度）算，检查推荐对不对
function checkBest(
  c: EvalCase,
  query: SpendQuery,
): { ok: boolean; detail: string } {
  const state = {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds:
      c.context.enrolledCampaignIds ?? initialEnrolledCampaignIds,
    usage: (c.context.usage ?? {}) as Parameters<typeof recommend>[1]["usage"],
  };
  const result = recommend(query, state, { cards, campaigns }, fallbackFx);
  const top = result.options
    .slice(0, 2)
    .map((o) => `${shortName(o.cardId)} ${o.method} ${formatMoney(o.saving)}`)
    .join("，");
  const problems: string[] = [];
  if (c.expect.noReward && (result.best?.saving.amount ?? 0) > 0)
    problems.push("应该没有返现");
  if (c.expect.bestCard && result.best?.cardId !== c.expect.bestCard) {
    problems.push(`应推荐${shortName(c.expect.bestCard)}`);
  }
  if (c.expect.method && result.best?.method !== c.expect.method)
    problems.push(`支付方式应是${c.expect.method}`);
  return {
    ok: problems.length === 0,
    detail: problems.length ? `${problems.join("，")}；实际：${top}` : top,
  };
}

const wantsBest = (c: EvalCase) => !!(c.expect.bestCard || c.expect.noReward);

// ===== 第一层：推荐（标准字段） =====
type Line = { id: string; ok: boolean; detail: string };

function layerOne(c: EvalCase): Line | null {
  const f = c.expect.fields;
  if (
    !wantsBest(c) ||
    !f?.amount ||
    !f.channel ||
    f.applePayAccepted === undefined
  )
    return null;
  if (!SUPPORTED.includes(f.amount.currency)) {
    return {
      id: c.id,
      ok: false,
      detail: `引擎暂不支持币种 ${f.amount.currency}`,
    };
  }
  const query: SpendQuery = {
    amount: {
      amount: f.amount.amount,
      currency: f.amount.currency as Currency,
    },
    merchant: f.merchant ?? undefined,
    category: f.category,
    region: f.region,
    channel: f.channel,
    applePayAccepted: f.applePayAccepted,
    date: c.context.date ?? DEMO_DATE,
  };
  return { id: c.id, ...checkBest(c, query) };
}

// ===== 第二层：理解（调模型） =====
const FIELD_NAMES = [
  "amount",
  "merchant",
  "category",
  "region",
  "channel",
  "applePayAccepted",
] as const;
type FieldName = (typeof FIELD_NAMES)[number];
const FIELD_LABEL: Record<FieldName, string> = {
  amount: "金额",
  merchant: "商户",
  category: "类别",
  region: "地区",
  channel: "线上线下",
  applePayAccepted: "Apple Pay",
};
// 商户名宽松比较：忽略大小写、空格和标点，一方包含另一方就算对
const norm = (s: string) => s.toLowerCase().replace(/[\s'’\-_.·]/g, "");
const sameMerchant = (a: string, b: string) =>
  norm(a).includes(norm(b)) || norm(b).includes(norm(a));

interface ModelLine {
  id: string;
  problems: string[];
  intentOk: boolean;
  fieldOk: Partial<Record<FieldName, boolean>>;
  tenseOk?: boolean;
  askBackOk?: boolean;
  bestOk?: boolean;
  ms: number;
  tokens?: { input: number; output: number };
}

async function layerTwo(c: EvalCase): Promise<ModelLine> {
  const outcome = await understand(c.input);
  const line: ModelLine = {
    id: c.id,
    problems: [],
    intentOk: false,
    fieldOk: {},
    ms: outcome.ms,
  };

  if (outcome.kind === "失败") {
    line.problems.push(`调用失败：${outcome.error.slice(0, 120)}`);
    return line;
  }
  if (outcome.kind === "拦截") {
    line.intentOk = c.expect.intent === "其他";
    if (!line.intentOk) line.problems.push(`被当成${outcome.blocked}拦下了`);
    return line;
  }

  const u = outcome.understanding;
  line.tokens = outcome.tokens;
  line.intentOk = u.intent === c.expect.intent;
  if (!line.intentOk)
    line.problems.push(`意图应是${c.expect.intent}，判成了${u.intent}`);

  const f = c.expect.fields;
  if (f) {
    const money = toMoney(u);
    const actual: Record<FieldName, string | boolean | null> = {
      amount: money ? `${money.amount} ${money.currency}` : null,
      merchant: u.merchant,
      category: u.category,
      region: u.region ?? "澳大利亚",
      channel: u.channel,
      applePayAccepted:
        u.applePayAccepted ?? (u.channel ? u.channel === "线下" : null),
    };
    const expected: Record<FieldName, string | boolean | null | undefined> = {
      amount: f.amount ? `${f.amount.amount} ${f.amount.currency}` : undefined,
      merchant: f.merchant,
      category: f.category,
      region: f.region,
      channel: f.channel,
      applePayAccepted: f.applePayAccepted,
    };
    for (const key of FIELD_NAMES) {
      const want = expected[key];
      if (want === undefined) continue;
      const got = actual[key];
      const ok =
        key === "merchant" && want !== null
          ? typeof got === "string" && sameMerchant(got, String(want))
          : got === want;
      line.fieldOk[key] = ok;
      if (!ok)
        line.problems.push(`${FIELD_LABEL[key]}应是 ${want}，抽成了 ${got}`);
    }
  }

  if (c.expect.tense) {
    // 题目里币种写成字符串，这里按引擎的币种类型用
    const recent = c.context.recentAutoLog as RecentAutoLog | undefined;
    const tense = resolveTense(u, recent);
    line.tenseOk = tense === c.expect.tense;
    if (!line.tenseOk)
      line.problems.push(`时态应是${c.expect.tense}，判成了${tense}`);
  }

  const query = toSpendQuery(u, c.context.date ?? DEMO_DATE);
  if (c.expect.askBack) {
    line.askBackOk = !query.ok || u.missing.length > 0;
    if (!line.askBackOk) line.problems.push("应该先反问，模型没提缺什么");
  }
  if (wantsBest(c)) {
    if (!query.ok) {
      line.bestOk = false;
      line.problems.push(`字段不够，没法推荐（缺${query.missing.join("、")}）`);
    } else {
      const best = checkBest(c, query.query);
      line.bestOk = best.ok;
      if (!best.ok) line.problems.push(`推荐：${best.detail}`);
    }
  }
  return line;
}

// ===== 打印 =====
const bySplit = (split: string) =>
  allCases.filter((c) => c.split === split).length;
const count = (pick: (c: EvalCase) => boolean) => cases.filter(pick).length;
const rate = (ok: number, total: number) =>
  total ? `${ok} / ${total}（${Math.round((ok / total) * 100)}%）` : "—";
const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return (
    sorted[
      Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
    ] ?? 0
  );
};

async function main() {
  console.log(
    `\n评测集 · ${splitArg}集 · ${cases.length} 道题（全部 ${allCases.length} 道：调试 ${bySplit("调试")}，验收 ${bySplit("验收")}）`,
  );
  console.log(`汇率：${fallbackFx.provider}\n`);

  const one = cases.map(layerOne).filter((r): r is Line => r !== null);
  console.log(
    `一、推荐（标准字段直接进引擎）：${rate(one.filter((r) => r.ok).length, one.length)}`,
  );
  for (const r of one)
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.id}  ${r.detail}`);

  if (!withModel) {
    console.log(`\n二、理解（加 --model 才调模型）`);
    console.log(
      `  意图分流 ${cases.length} 道；字段抽取 ${count((c) => !!c.expect.fields)} 道；时态判断 ${count((c) => !!c.expect.tense)} 道`,
    );
  } else {
    console.log(`\n二、理解（模型 ${MODEL_ID}，逐题调用）`);
    const two: ModelLine[] = [];
    for (const c of cases) {
      const line = await layerTwo(c);
      two.push(line);
      console.log(
        `  ${line.problems.length ? "✗" : "✓"} ${c.id}  ${line.ms}ms  ${line.problems.join("；") || c.input}`,
      );
    }
    const ok = (pick: (l: ModelLine) => boolean | undefined) =>
      two.filter((l) => pick(l) === true).length;
    const has = (pick: (l: ModelLine) => boolean | undefined) =>
      two.filter((l) => pick(l) !== undefined).length;
    console.log(
      `\n  意图分流准确率：${rate(
        ok((l) => l.intentOk),
        two.length,
      )}`,
    );
    for (const key of FIELD_NAMES) {
      console.log(
        `  ${FIELD_LABEL[key]}准确率：${rate(
          ok((l) => l.fieldOk[key]),
          has((l) => l.fieldOk[key]),
        )}`,
      );
    }
    console.log(
      `  时态判断：${rate(
        ok((l) => l.tenseOk),
        has((l) => l.tenseOk),
      )}`,
    );
    console.log(
      `  该反问时反问：${rate(
        ok((l) => l.askBackOk),
        has((l) => l.askBackOk),
      )}`,
    );
    console.log(
      `  推荐（模型抽的字段进引擎）：${rate(
        ok((l) => l.bestOk),
        has((l) => l.bestOk),
      )}`,
    );
    console.log(
      `  整题全对：${rate(two.filter((l) => l.problems.length === 0).length, two.length)}`,
    );

    const called = two.filter((l) => l.tokens);
    if (called.length) {
      const ms = called.map((l) => l.ms);
      const input = called.reduce((s, l) => s + l.tokens!.input, 0);
      const output = called.reduce((s, l) => s + l.tokens!.output, 0);
      const avgCost = estimateCostUsd(input, output) / called.length;
      console.log(
        `\n  响应时间：P50 ${percentile(ms, 50)}ms，P90 ${percentile(ms, 90)}ms（PRD 要求日常 P90 ≤ 3 秒，这只是理解这一步）`,
      );
      console.log(
        `  用量：平均每次输入 ${Math.round(input / called.length)} token、输出 ${Math.round(output / called.length)} token；` +
          `估算每次 US$${avgCost.toFixed(5)}（闲时价，高峰翻倍）`,
      );
    }
  }

  console.log(`\n三、回答（第 4 步跑）`);
  console.log(
    `  数字核对 ${count((c) => !!c.expect.fields)} 道；必须讲到 ${count((c) => c.expect.mustMention.length > 0)} 道；` +
      `不能出现 ${count((c) => c.expect.mustNotMention.length > 0)} 道；应先反问 ${count((c) => !!c.expect.askBack)} 道`,
  );

  const tags = new Map<string, number>();
  for (const c of cases)
    for (const t of c.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  console.log(
    `\n覆盖的情况：${[...tags].map(([t, n]) => `${t} ${n}`).join("、")}\n`,
  );
}

main();
