// 跑评测集：npm run eval（默认只跑调试集）
//   npm run eval -- --split 验收   定版时才跑验收集，平时不看、不拿来调
//   npm run eval -- --split 全部
//
// 评测分三层，现在能跑第一层：
//   1. 推荐：把标准答案里的字段直接交给规则引擎，看推荐的卡对不对（不经过模型）
//   2. 理解：模型判断的意图、抽出的字段，和标准答案比（第 3 步接模型后跑）
//   3. 回答：回答里的数字是否都来自引擎、必须讲的点讲没讲、不能讲的有没有讲（第 4 步）
// 汇率固定用备用汇率，保证每次跑的结果一样。

import { readFileSync } from "node:fs";
import { campaigns, cards } from "../lib/cards";
import { fallbackFx } from "../lib/fx";
import { CURRENCIES, formatMoney, type Currency } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import type { SpendQuery } from "../lib/recommend/types";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import { evalSetSchema, type EvalCase } from "../evals/case-schema";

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

// ===== 第一层：推荐 =====
type Result = { id: string; ok: boolean; detail: string };

function checkRecommendation(c: EvalCase): Result | null {
  const f = c.expect.fields;
  const wantsCheck = c.expect.bestCard || c.expect.noReward;
  if (
    !wantsCheck ||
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
    merchant: f.merchant,
    category: f.category,
    region: f.region,
    channel: f.channel,
    applePayAccepted: f.applePayAccepted,
    date: c.context.date ?? DEMO_DATE,
  };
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
    id: c.id,
    ok: problems.length === 0,
    detail: problems.length ? `${problems.join("，")}；实际：${top}` : top,
  };
}

const results = cases
  .map(checkRecommendation)
  .filter((r): r is Result => r !== null);
const passed = results.filter((r) => r.ok).length;

// ===== 打印 =====
const count = (pick: (c: EvalCase) => boolean) => cases.filter(pick).length;
const bySplit = (split: string) =>
  allCases.filter((c) => c.split === split).length;
console.log(
  `\n评测集 · ${splitArg}集 · ${cases.length} 道题（全部 ${allCases.length} 道：调试 ${bySplit("调试")}，验收 ${bySplit("验收")}）`,
);
console.log(`汇率：${fallbackFx.provider}\n`);

console.log(
  `一、推荐（标准字段直接进引擎）：${passed} / ${results.length} 通过`,
);
for (const r of results)
  console.log(`  ${r.ok ? "✓" : "✗"} ${r.id}  ${r.detail}`);

console.log(`\n二、理解（第 3 步接模型后跑）`);
console.log(
  `  意图分流 ${cases.length} 道；字段抽取 ${count((c) => !!c.expect.fields)} 道；时态判断 ${count((c) => !!c.expect.tense)} 道`,
);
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
