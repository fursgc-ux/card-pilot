// 跑评测集：npm run eval（默认只跑调试集）
//   npm run eval -- --split 验收   定版时才跑验收集，平时不看、不拿来调
//   npm run eval -- --split 全部
//   npm run eval -- --model        加跑第二层：真的调用大模型（需要 .env.local 里的 DEEPSEEK_API_KEY）
//   npm run eval -- --answer       再加跑第三层：完整问答 + 模型当裁判（会多调两次模型；裁判是 Gemini）
//
// 评测分三层：
//   1. 推荐：把标准答案里的字段直接交给规则引擎，看推荐的卡对不对（不经过模型）
//   2. 理解：模型判断的意图、抽出的字段、时态，和标准答案比；再把模型抽的字段交给引擎，看推荐对不对
//   3. 回答：回答里的数字是否都来自引擎、必须讲的点讲没讲、不能讲的有没有讲（第 4 步）
// 汇率固定用备用汇率，保证每次跑的结果一样。

import { readFileSync } from "node:fs";
import { campaigns, cards } from "../lib/cards";
import { merchantNotes } from "../lib/merchants";

import { fallbackFx } from "../lib/fx";
import { estimateCostUsd, MODEL_ID } from "../lib/llm";
import { CURRENCIES, formatMoney, type Currency } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import type {
  Recommendation,
  SpendQuery,
  UserState,
} from "../lib/recommend/types";
import { ask, type AskResult } from "../lib/ask";
import { checkNumbers } from "../lib/answer/check-numbers";
import { answerText } from "../lib/answer/view";
import { judge, judgeModelId } from "../evals/judge";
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
const withAnswer = args.includes("--answer");
const withModel = args.includes("--model") || withAnswer;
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
  if (withAnswer && !process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error(
      "裁判换成了 Gemini（evals/judge.ts），--answer 还需要 .env.local 里的 GOOGLE_GENERATIVE_AI_API_KEY",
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

// 题目背景里的用户：示例用户的三张卡，报名和已用额度按题目写的来
function userFor(c: EvalCase): UserState {
  return {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds:
      c.context.enrolledCampaignIds ?? initialEnrolledCampaignIds,
    usage: (c.context.usage ?? {}) as UserState["usage"],
  };
}

// 把一笔消费交给引擎，按题目的背景（报名、额度）算，检查推荐对不对
function checkBest(
  c: EvalCase,
  query: SpendQuery,
): { ok: boolean; detail: string } {
  const result = recommend(
    query,
    userFor(c),
    { cards, campaigns, merchantNotes },
    fallbackFx,
  );
  return judgeBest(c, result);
}

// 推荐的卡、支付方式对不对；第一层（标准字段）和第三层（完整问答）共用
function judgeBest(
  c: EvalCase,
  result: Recommendation,
): { ok: boolean; detail: string } {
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
  adviceOk?: boolean; // 购物咨询识别对不对（第 6b 步）
  adviceWanted?: boolean; // 这道题该不该联网比价
  ms: number;
  tokens?: { input: number; output: number };
}

async function layerTwo(c: EvalCase): Promise<ModelLine> {
  const outcome = await understand(c.input, c.context.previous);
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
  line.adviceWanted = c.expect.shoppingAdvice;
  line.adviceOk = u.shoppingAdvice === c.expect.shoppingAdvice;
  if (!line.adviceOk)
    line.problems.push(
      c.expect.shoppingAdvice
        ? "是购物咨询，该联网比价，没识别出来"
        : "不是购物咨询，却判成要联网比价",
    );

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

// ===== 第三层：完整问答 =====
interface AnswerLine {
  id: string;
  result: AskResult;
  problems: string[];
  numbersOk?: boolean; // 最终给用户的回答，数字都在资料清单里
  modelPassed?: boolean; // 模型写的原文是否通过核对（没通过就用了模板）
  bestOk?: boolean;
  askBackOk?: boolean;
  mention?: { ok: number; total: number };
  violations?: number;
  judgeTokens?: { input: number; output: number };
}

async function layerThree(c: EvalCase): Promise<AnswerLine> {
  const result = await ask(c.input, {
    user: userFor(c),
    library: { cards, campaigns, merchantNotes },
    date: c.context.date ?? DEMO_DATE,
    fx: fallbackFx,
    recentAutoLog: c.context.recentAutoLog as RecentAutoLog | undefined,
    previous: c.context.previous,
  });
  const line: AnswerLine = { id: c.id, result, problems: [] };

  // 推荐和问答（查进度、问规则）都由模型照资料写，都要核对数字
  if (result.kind === "推荐" || result.kind === "问答") {
    line.modelPassed = result.check?.ok === true;
    if (result.check && !result.check.ok)
      line.problems.push(
        `模型写了资料里没有的数字 ${result.check.unknown.join("、")}，换成了模板`,
      );
    else if (result.usedTemplate) line.problems.push("解释出错，用了模板");
    line.numbersOk = checkNumbers(result.text, result.facts ?? []).ok;
    if (!line.numbersOk) line.problems.push("最终回答里有资料外的数字");
  }
  if (wantsBest(c)) {
    if (!result.recommendation) {
      line.bestOk = false;
      line.problems.push(`应给推荐，实际是"${result.kind}"`);
    } else {
      const best = judgeBest(c, result.recommendation);
      line.bestOk = best.ok;
      if (!best.ok) line.problems.push(`推荐：${best.detail}`);
    }
  }
  if (c.expect.askBack) {
    // 第 5 步起信息不全时先给方案再请补充（待补充），也算问到了
    line.askBackOk = result.kind === "反问" || result.kind === "待补充";
    if (!line.askBackOk) line.problems.push("应该先反问");
  }

  const { mustMention, mustNotMention } = c.expect;
  if (mustMention.length || mustNotMention.length) {
    try {
      // 用户实际看到的是"结论卡 + 解释"，裁判也要看这两样（第 5 步起解释不重复卡片）
      // 和网页上一致：结论卡、方案卡都由 ask() 生成
      const card = result.card ?? null;
      const shown = card
        ? `【${card.kind === "daily" ? "结论卡" : "方案卡"}】\n${answerText(card)}\n\n【解释】\n${result.text}`
        : result.text;
      const verdict = await judge(c.input, shown, mustMention, mustNotMention);
      const missed = mustMention.filter((_, i) => !verdict.mustMention[i]?.ok);
      const hit = mustNotMention.filter(
        (_, i) => verdict.mustNotMention[i]?.violated,
      );
      line.mention = {
        ok: mustMention.length - missed.length,
        total: mustMention.length,
      };
      line.violations = hit.length;
      for (const point of missed) line.problems.push(`没讲到：${point}`);
      for (const point of hit) line.problems.push(`不该出现：${point}`);
    } catch (error) {
      line.problems.push(
        `裁判出错：${error instanceof Error ? error.message : error}`,
      );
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
    const wanted = two.filter((l) => l.adviceWanted === true);
    const notWanted = two.filter((l) => l.adviceWanted === false);
    console.log(
      `  购物咨询识别：该联网的识别出 ${rate(
        wanted.filter((l) => l.adviceOk).length,
        wanted.length,
      )}；不该联网的误判 ${notWanted.filter((l) => l.adviceOk === false).length} / ${notWanted.length} 道`,
    );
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

  if (!withAnswer) {
    console.log(`\n三、回答（加 --answer 才跑）`);
    console.log(
      `  必须讲到 ${count((c) => c.expect.mustMention.length > 0)} 道；` +
        `不能出现 ${count((c) => c.expect.mustNotMention.length > 0)} 道；应先反问 ${count((c) => !!c.expect.askBack)} 道`,
    );
  } else {
    console.log(
      `\n三、回答（完整问答，裁判是 ${judgeModelId()}；回答原文供人抽查）`,
    );
    const three: AnswerLine[] = [];
    for (const c of cases) {
      const line = await layerThree(c);
      three.push(line);
      const r = line.result;
      console.log(
        `  ${line.problems.length ? "✗" : "✓"} ${c.id}  ${r.ms.total}ms  [${r.kind}${r.usedTemplate ? "·模板" : ""}]  ${c.input}`,
      );
      for (const p of line.problems) console.log(`      ✗ ${p}`);
      console.log(`      ${r.text}`);
    }
    const ok = (pick: (l: AnswerLine) => boolean | undefined) =>
      three.filter((l) => pick(l) === true).length;
    const has = (pick: (l: AnswerLine) => boolean | undefined) =>
      three.filter((l) => pick(l) !== undefined).length;
    const sum = (pick: (l: AnswerLine) => number | undefined) =>
      three.reduce((s, l) => s + (pick(l) ?? 0), 0);
    console.log(
      `\n  数字一致（最终回答）：${rate(
        ok((l) => l.numbersOk),
        has((l) => l.numbersOk),
      )}`,
    );
    console.log(
      `  模型原文通过数字核对：${rate(
        ok((l) => l.modelPassed),
        has((l) => l.modelPassed),
      )}（没通过的换成了模板）`,
    );
    console.log(
      `  推荐对：${rate(
        ok((l) => l.bestOk),
        has((l) => l.bestOk),
      )}；该反问时反问：${rate(
        ok((l) => l.askBackOk),
        has((l) => l.askBackOk),
      )}`,
    );
    console.log(
      `  必须讲到的要点：${rate(
        sum((l) => l.mention?.ok),
        sum((l) => l.mention?.total),
      )}；` + `不能出现的内容出现了 ${sum((l) => l.violations)} 次`,
    );
    console.log(
      `  端到端成功（整题全对）：${rate(three.filter((l) => !l.problems.length).length, three.length)}`,
    );

    const called = three.filter((l) => l.result.tokens.input > 0);
    const total = three.map((l) => l.result.ms.total).filter((ms) => ms > 0);
    const recommended = three.filter((l) => l.result.kind === "推荐");
    const input = called.reduce((s, l) => s + l.result.tokens.input, 0);
    const output = called.reduce((s, l) => s + l.result.tokens.output, 0);
    console.log(
      `\n  响应时间（整条问答，调了模型的题）：P50 ${percentile(total, 50)}ms，P90 ${percentile(total, 90)}ms；` +
        `出推荐的题 P90 ${percentile(
          recommended.map((l) => l.result.ms.total),
          90,
        )}ms（PRD：整段说完 P90 ≤ 3 秒）`,
    );
    // 第 5 步：页面先显示结论卡，用户最先看到的是这个时间
    const cardTimes = recommended
      .map((l) => l.result.ms.card)
      .filter((ms): ms is number => ms !== undefined);
    if (cardTimes.length)
      console.log(
        `  结论卡出现：P50 ${percentile(cardTimes, 50)}ms，P90 ${percentile(cardTimes, 90)}ms（PRD：P90 ≤ 1.5 秒）`,
      );
    const answered = three.filter((l) => l.result.kind === "问答");
    if (answered.length)
      console.log(
        `  查进度、问规则的题 P90 ${percentile(
          answered.map((l) => l.result.ms.total),
          90,
        )}ms（比推荐多一次分流调用）`,
      );
    if (called.length)
      console.log(
        `  用量：平均每题输入 ${Math.round(input / called.length)} token、输出 ${Math.round(output / called.length)} token；` +
          `估算每题 US$${(estimateCostUsd(input, output) / called.length).toFixed(5)}（不含裁判）`,
      );
  }

  const tags = new Map<string, number>();
  for (const c of cases)
    for (const t of c.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  console.log(
    `\n覆盖的情况：${[...tags].map(([t, n]) => `${t} ${n}`).join("、")}\n`,
  );
}

main();
