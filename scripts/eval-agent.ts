// 跑 Agent 比价的评测：npm run eval:agent（默认每道题跑 2 次）
//   npm run eval:agent -- --only G02 只跑一道题
//   npm run eval:agent -- --runs 3
//   npm run eval:agent -- --thinking low      调思考档位（low、medium、high），不写用模型默认
//   npm run eval:agent -- --timeout 120       超时放宽到 120 秒（只用来看"到底要多久"，默认 60 秒）
// 需要 .env.local 里的 GOOGLE_GENERATIVE_AI_API_KEY。题目在 evals/agent-cases.json。
//
// 网上的价格会变，没法事先写标准价格，所以这里评"过程"和"稳定性"，不评标准答案：
//   每次看五点：不报错、真的搜了、用了工具、点名的商家都查了、不超过 3 家
//   另外统计：用没用上模型写的解释（没过数字核对、或开头说的那家不是卡片第一名，就换模板）、每行有没有找到商家自己的网页出处、
//   同一道题跑几次同一家的价格是否一致、第一家价格多久出来、整段多久、多少钱
// 完整记录存 data/private/eval-runs/agent-时间.json（不提交）；终端只打汇总。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";
import {
  estimateAgentCostUsd,
  agentModelId,
  MAX_MERCHANTS,
} from "../lib/agent/model";
import { runAgent, type AgentRun } from "../lib/agent/run";
import { merchantKey } from "../lib/agent/sources";
import { campaigns, cards } from "../lib/cards";
import { fallbackFx } from "../lib/fx";
import { merchantNotes } from "../lib/merchants";
import { formatMoney } from "../lib/money";

(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

try {
  process.loadEnvFile(".env.local");
} catch {}
if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
  console.error(".env.local 里还没有 GOOGLE_GENERATIVE_AI_API_KEY");
  process.exit(1);
}

const args = process.argv.slice(2);
const runs = args.includes("--runs")
  ? Number(args[args.indexOf("--runs") + 1])
  : 2;

const only = args.includes("--only")
  ? args[args.indexOf("--only") + 1]
  : undefined;

const THINKING = ["low", "medium", "high"] as const;
const thinkingArg = args.includes("--thinking")
  ? args[args.indexOf("--thinking") + 1]
  : undefined;
if (
  thinkingArg &&
  !THINKING.includes(thinkingArg as (typeof THINKING)[number])
) {
  console.error(`--thinking 只能是 ${THINKING.join("、")}`);
  process.exit(1);
}
const thinking = thinkingArg as (typeof THINKING)[number] | undefined;
const timeoutSec = args.includes("--timeout")
  ? Number(args[args.indexOf("--timeout") + 1])
  : undefined;
if (timeoutSec !== undefined && !(timeoutSec > 0 && timeoutSec <= 300)) {
  console.error("--timeout 要写 1 到 300 之间的秒数");
  process.exit(1);
}

const caseSchema = z.object({
  id: z.string().regex(/^G\d{2}$/),
  split: z.enum(["调试", "验收"]),
  input: z.string().min(1),
  mustMerchants: z.array(z.string()),
  why: z.string(),
});
const cases = z
  .array(caseSchema)
  .parse(JSON.parse(readFileSync("evals/agent-cases.json", "utf8")))
  .filter((c) => c.split === "调试")
  .filter((c) => !only || c.id === only);

const DEMO_DATE = "2026-12-05";
// 汇率固定用备用汇率，保证每次跑的结果可比
const ctx = {
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: DEMO_DATE,
};

interface RunRecord {
  id: string;
  run: number;
  result: AgentRun;
  firstQuoteMs: number | null; // 第一家价格算出来用了多久（页面上第一条真进度）
  checks: {
    noError: boolean;
    searched: boolean;
    usedTool: boolean;
    namedAll: boolean;
    withinLimit: boolean;
  };
}

const mark = (b: boolean) => (b ? "✓" : "✗");
const percentile = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.ceil(p * sorted.length) - 1] : NaN;

async function main() {
  console.log(
    `模型 ${agentModelId()}，思考档位 ${thinking ?? "默认"}，超时 ${timeoutSec ?? 60} 秒，日期 ${DEMO_DATE}，${cases.length} 道题，每道跑 ${runs} 次\n`,
  );
  const records: RunRecord[] = [];

  for (const c of cases) {
    for (let run = 1; run <= runs; run++) {
      const started = Date.now();
      let firstQuoteMs: number | null = null;
      const result = await runAgent(
        c.input,
        ctx,
        {
          onProgress: () => {
            firstQuoteMs ??= Date.now() - started;
          },
        },
        {
          thinking,
          ...(timeoutSec && { timeoutMs: timeoutSec * 1000 }),
        },
      );
      // 交给过工具的都算"查了"，不管有没有出处；有没有出处另外统计
      const rows = result.ok
        ? [...result.answer.rows, ...result.answer.unsourced]
        : [];
      const keys = new Set(rows.map((r) => merchantKey(r.merchant)));
      const checks = {
        noError: result.ok,
        searched:
          result.ok &&
          (result.searchQueries.length > 0 || result.answer.sources.length > 0),
        usedTool: rows.length > 0,
        namedAll: c.mustMerchants.every((m) => keys.has(merchantKey(m))),
        withinLimit:
          result.ok &&
          new Set(result.merchantsTried.map(merchantKey)).size <= MAX_MERCHANTS,
      };
      records.push({ id: c.id, run, result, firstQuoteMs, checks });

      if (!result.ok) {
        console.log(
          `${c.id} 第 ${run} 次  ✗ ${result.reason}（${result.ms} ms，第一条进度 ${firstQuoteMs ?? "没有"} ms）：${result.error ?? ""}`,
        );
        continue;
      }
      const prices = rows
        .map(
          (r) =>
            `${r.merchant} ${formatMoney(r.price)}${r.sources.length ? "" : "（无出处，没参与比较）"}`,
        )
        .join("、");
      console.log(
        `${c.id} 第 ${run} 次  搜了 ${mark(checks.searched)}  用了工具 ${mark(checks.usedTool)}  点名的都查了 ${mark(checks.namedAll)}  不超过 ${MAX_MERCHANTS} 家 ${mark(checks.withinLimit)}  用了模型的解释 ${mark(!result.answer.usedTemplate)}  ${result.ms} ms（第一家 ${firstQuoteMs ?? "-"} ms）\n      ${prices || "没有查到价格"}`,
      );
    }
  }

  // ===== 汇总 =====
  const passed = records.filter((r) => Object.values(r.checks).every(Boolean));
  const ok = records.flatMap((r) => (r.result.ok ? [r.result] : []));
  const allRows = ok.flatMap((r) => [...r.answer.rows, ...r.answer.unsourced]);
  const times = ok.map((r) => r.ms).sort((a, b) => a - b);
  const firsts = records
    .flatMap((r) => (r.firstQuoteMs === null ? [] : [r.firstQuoteMs]))
    .sort((a, b) => a - b);

  // 同一道题、同一家，几次查到的价格是否一致。只比有出处的价格：
  // 第 6a 步第三次评测，不一致的 4 处里有 3 处牵涉没出处的价格，有出处的几次都一样
  const unstable: string[] = [];
  for (const c of cases) {
    const byMerchant = new Map<string, Set<string>>();
    for (const r of records.filter((x) => x.id === c.id))
      for (const row of r.result.ok ? r.result.answer.rows : []) {
        const set = byMerchant.get(row.merchant) ?? new Set<string>();
        byMerchant.set(row.merchant, set.add(formatMoney(row.price)));
      }
    for (const [m, set] of byMerchant)
      if (set.size > 1) unstable.push(`${c.id} ${m}：${[...set].join(" / ")}`);
  }
  const over40 = ok.filter((r) => r.ms > 40_000).length;

  const tokensIn = ok.reduce((s, r) => s + r.tokens.input, 0);
  const tokensOut = ok.reduce((s, r) => s + r.tokens.output, 0);
  const searches = ok.reduce((s, r) => s + r.searchQueries.length, 0);

  console.log(`\n五点全过：${passed.length} / ${records.length}`);
  console.log(
    `用了模型写的解释：${ok.filter((r) => !r.answer.usedTemplate).length} / ${ok.length}（其余没过核对、或开头说的那家和卡片第一名对不上，换成了代码写的模板，数字仍然正确）`,
  );
  console.log(
    `找到商家自己的网页出处：${allRows.filter((r) => r.sources.length).length} / ${allRows.length} 行`,
  );
  console.log(
    `有出处的价格一致性：${unstable.length ? `有 ${unstable.length} 处不一致——${unstable.join("；")}` : "同一家几次查到的价格都一样"}`,
  );
  console.log(
    `耗时：整段 P50 ${percentile(times, 0.5)} ms、P90 ${percentile(times, 0.9)} ms，超过 40 秒的 ${over40} / ${ok.length} 次（次数少时 P90 就是最慢那一次，看个大概）；第一家价格出来 P50 ${percentile(firsts, 0.5)} ms、P90 ${percentile(firsts, 0.9)} ms`,
  );
  console.log(
    `花费：平均每题输入 ${Math.round(tokensIn / (ok.length || 1))}、输出 ${Math.round(tokensOut / (ok.length || 1))} token，约 US$${(estimateAgentCostUsd(tokensIn, tokensOut) / (ok.length || 1)).toFixed(4)}（粗算）；共搜索 ${searches} 次，在每月免费额度内不另收费`,
  );

  mkdirSync("data/private/eval-runs", { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  const file = `data/private/eval-runs/agent-${stamp}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      {
        model: agentModelId(),
        thinking: thinking ?? "默认",
        timeoutSec: timeoutSec ?? 60,
        date: DEMO_DATE,
        records,
      },
      null,
      2,
    ),
  );
  console.log(`完整记录：${file}`);
}

main();
