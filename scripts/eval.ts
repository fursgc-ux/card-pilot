// 规则引擎评测：npm run eval（默认只跑调试集）
//   npm run eval -- --split 验收   定版时才跑验收集，平时不看、不拿来调
//   npm run eval -- --split 全部
//
// 把标准答案里的字段直接交给规则引擎，看推荐的卡、支付方式对不对。不经过模型，不需要密钥，几秒跑完；
// 改了卡库或规则引擎就跑一遍。标准答案是人按规则手算的（evals/README.md）。
// 汇率固定用备用汇率，保证每次跑的结果一样。
//
// 原来还有第二层（旧版流程的模型理解）和第三层（旧版完整问答），用来和对话版比；
// 第 7 步评测报告（docs/评测报告-M3.md）写完后，旧版流程删掉，这两层也一起删了。
// 对话版的评测是 npm run eval:chat。

import { readFileSync } from "node:fs";
import { campaigns, cards } from "../lib/cards";
import { merchantNotes } from "../lib/merchants";

import { fallbackFx } from "../lib/fx";
import { CURRENCIES, formatMoney, type Currency } from "../lib/money";
import { recommend } from "../lib/recommend/engine";
import type {
  Recommendation,
  SpendQuery,
  UserState,
} from "../lib/recommend/types";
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

// 推荐的卡、支付方式对不对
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

// ===== 推荐（标准字段直接进引擎） =====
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

const bySplit = (split: string) =>
  allCases.filter((c) => c.split === split).length;
const rate = (ok: number, total: number) =>
  total ? `${ok} / ${total}（${Math.round((ok / total) * 100)}%）` : "—";

function main() {
  console.log(
    `\n评测集 · ${splitArg}集 · ${cases.length} 道题（全部 ${allCases.length} 道：调试 ${bySplit("调试")}，验收 ${bySplit("验收")}）`,
  );
  console.log(`汇率：${fallbackFx.provider}\n`);

  const one = cases.map(layerOne).filter((r): r is Line => r !== null);
  console.log(
    `推荐（标准字段直接进引擎）：${rate(one.filter((r) => r.ok).length, one.length)}`,
  );
  for (const r of one)
    console.log(`  ${r.ok ? "✓" : "✗"} ${r.id}  ${r.detail}`);

  const tags = new Map<string, number>();
  for (const c of cases)
    for (const t of c.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
  console.log(
    `\n覆盖的情况：${[...tags].map(([t, n]) => `${t} ${n}`).join("、")}\n`,
  );
  if (one.some((r) => !r.ok)) process.exitCode = 1;
}

main();
