// 账单截图识别评测：npm run eval:statements（M5 第 3 小步）
// 同一批假截图（evals/statements/png/，由 npm run make:statements 画出来）让 DeepSeek 和 Gemini 各读一遍，按项目主人定的标准比：
// 金额和类型必须全对（每张截图不漏行、不多行、每行金额和类型都对），两家都过线就选便宜的。日期、描述、原币只统计、不卡线。
// 参数：--split 调试|验收（默认调试；验收集平时不跑，定版时才跑）  --model deepseek|gemini|both（默认 both）
//       --repeat N（每张读几遍，默认 1）  --only 截图 id（只跑一张）
//       --jpeg（先压成 JPEG 再读，和网页上传前压缩的一样，看压缩会不会读错，M5 第 4 小步）
// 要 .env.local 里的 DEEPSEEK_API_KEY 和 GOOGLE_GENERATIVE_AI_API_KEY；截图是假的，不涉及真实数据。
// 完整记录存 data/private/eval-runs/statements-时间.json（不提交）。

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { statementCases } from "../evals/statements/cases";
import { estimateAgentCostUsd } from "../lib/agent/model";
import { estimateCostUsd, MODEL_ID } from "../lib/llm";
import { formatMoney } from "../lib/money";
import {
  geminiStatementModelId,
  statementReader,
  type StatementProvider,
} from "../lib/statement/read";
import {
  scoreScreen,
  summarize,
  type ScreenScore,
} from "../lib/statement/score";
import type { StatementRow } from "../lib/statement/types";

try {
  process.loadEnvFile(".env.local");
} catch {}
// AI SDK 的提示（比如 DeepSeek 的 JSON 格式是兼容模式）会混进每一行输出，评测时关掉
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const split = arg("split") ?? "调试";
const which = arg("model") ?? "both";
const repeat = Number(arg("repeat") ?? 1);
const only = arg("only");
const jpeg = process.argv.includes("--jpeg");
const providers: StatementProvider[] =
  which === "both" ? ["deepseek", "gemini"] : [which as StatementProvider];

const cost = (p: StatementProvider, input: number, output: number) =>
  p === "deepseek"
    ? estimateCostUsd(input, output)
    : estimateAgentCostUsd(input, output);
const modelName = (p: StatementProvider) =>
  p === "deepseek" ? MODEL_ID : geminiStatementModelId();

const row = (r: StatementRow) =>
  `${r.date} ${r.description} ${formatMoney(r.amount)}${r.original ? `（${formatMoney(r.original)}）` : ""} ${r.type}`;

const pct = (a: number, b: number) =>
  b === 0 ? "—" : `${a}/${b}（${Math.round((a / b) * 100)}%）`;
// 第 q 分位（P50、P90）：排好序取对应位置
const percentile = (xs: number[], q: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return (
    s[Math.max(0, Math.min(s.length - 1, Math.ceil(s.length * q) - 1))] ?? 0
  );
};

interface Run {
  provider: StatementProvider;
  id: string;
  attempt: number;
  ok: boolean; // 读出来了（没超时、没出错）
  error?: string;
  score?: ScreenScore;
  rows?: StatementRow[];
  dropped?: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

async function main() {
  const cases = statementCases.filter(
    (c) => c.split === split && (!only || c.id === only),
  );
  if (cases.length === 0) {
    console.error(
      `没有符合条件的截图（split=${split}${only ? `, only=${only}` : ""}）`,
    );
    process.exit(1);
  }
  console.log(
    `截图识别评测 · ${split}集 ${cases.length} 张 × ${repeat} 遍${jpeg ? " · 先压成 JPEG" : ""} · 模型：${providers.map(modelName).join("、")}\n`,
  );
  const runs: Run[] = [];
  for (const provider of providers) {
    console.log(`=== ${modelName(provider)} ===`);
    for (const c of cases) {
      const png = readFileSync(`evals/statements/png/${c.id}.png`);
      // 网页上传前在手机上压成 JPEG（质量 0.85，lib/image.ts）；这里用同样的质量压，看读得准不准
      // sharp 是 Next.js 自带的图片库，不用另装
      const image = jpeg
        ? {
            data: new Uint8Array(
              await (
                await import("sharp")
              )
                .default(png)
                .flatten({ background: "#fff" })
                .jpeg({ quality: 85 })
                .toBuffer(),
            ),
            mediaType: "image/jpeg",
          }
        : { data: new Uint8Array(png), mediaType: "image/png" };
      for (let attempt = 1; attempt <= repeat; attempt++) {
        let error = "";
        const reading = await statementReader(provider, (e) => {
          error = String(e).split("\n")[0].slice(0, 200);
        })(image);
        if (!reading) {
          runs.push({
            provider,
            id: c.id,
            attempt,
            ok: false,
            error,
            inputTokens: 0,
            outputTokens: 0,
            ms: 0,
          });
          console.log(`✗ ${c.id}#${attempt} 没读出来：${error}`);
          continue;
        }
        const score = scoreScreen(c.rows, reading.rows);
        runs.push({
          provider,
          id: c.id,
          attempt,
          ok: true,
          score,
          rows: reading.rows,
          dropped: reading.dropped,
          inputTokens: reading.inputTokens,
          outputTokens: reading.outputTokens,
          ms: reading.ms,
        });
        const soft = score.rows.filter(
          (r) => r.got && (!r.dateOk || !r.descOk || r.originalOk === false),
        );
        console.log(
          `${score.pass ? "✓" : "✗"} ${c.id}#${attempt}（${c.bank}）${(reading.ms / 1000).toFixed(1)} 秒 · ${reading.inputTokens}/${reading.outputTokens} token` +
            (reading.dropped ? ` · 代码扔掉 ${reading.dropped} 行` : ""),
        );
        for (const r of score.rows) {
          if (!r.got) console.log(`    漏读：${row(r.truth)}`);
          else if (!r.amountOk || !r.typeOk)
            console.log(
              `    读错：应为 ${row(r.truth)}\n          读成 ${row(r.got)}`,
            );
        }
        for (const e of score.extra) console.log(`    多读：${row(e)}`);
        for (const r of soft)
          console.log(
            `    小错：应为 ${row(r.truth)}\n          读成 ${row(r.got!)}`,
          );
      }
    }
    console.log("");
  }

  console.log("=== 汇总 ===");
  const verdicts: {
    provider: StatementProvider;
    passedAll: boolean;
    avgCost: number;
  }[] = [];
  for (const provider of providers) {
    const mine = runs.filter((r) => r.provider === provider);
    const scored = mine.filter((r) => r.score).map((r) => r.score!);
    const s = summarize(scored);
    const failed = mine.filter((r) => !r.ok).length;
    const totalCost = mine.reduce(
      (n, r) => n + cost(provider, r.inputTokens, r.outputTokens),
      0,
    );
    const avgCost = mine.length ? totalCost / mine.length : 0;
    const passedAll = failed === 0 && s.passed === mine.length;
    verdicts.push({ provider, passedAll, avgCost });
    console.log(`${modelName(provider)}`);
    console.log(
      `  过线（金额和类型全对）：${pct(s.passed, mine.length)}${failed ? `，其中 ${failed} 次没读出来` : ""}`,
    );
    console.log(
      `  行：金额和类型都对 ${pct(s.amountTypeOk, s.rows)}，漏读 ${s.missing}，多读 ${s.extra}`,
    );
    console.log(
      `  小项：日期 ${pct(s.dateOk, s.rows)}，描述 ${pct(s.descOk, s.rows)}，原币 ${pct(s.originalOk, s.originalTotal)}`,
    );
    const ms = mine.filter((r) => r.ok).map((r) => r.ms);
    console.log(
      `  速度：P50 ${(percentile(ms, 0.5) / 1000).toFixed(1)} 秒，P90 ${(percentile(ms, 0.9) / 1000).toFixed(1)} 秒`,
    );
    console.log(
      `  花费：每张约 US$${avgCost.toFixed(5)}（按 lib 里的价格估，以账单为准）`,
    );
  }
  const passing = verdicts
    .filter((v) => v.passedAll)
    .sort((a, b) => a.avgCost - b.avgCost);
  console.log(
    passing.length
      ? `\n按项目主人定的标准：过线的 ${passing.map((v) => modelName(v.provider)).join("、")}，最便宜的是 ${modelName(passing[0].provider)}`
      : "\n按项目主人定的标准：没有模型过线（金额和类型要全对）",
  );

  const dir = "data/private/eval-runs";
  mkdirSync(dir, { recursive: true });
  const file = join(
    dir,
    `statements-${new Date().toISOString().replace(/[:.]/g, "-")}.json`,
  );
  writeFileSync(
    file,
    JSON.stringify(
      { split, repeat, providers: providers.map(modelName), runs },
      null,
      2,
    ),
  );
  console.log(`完整记录：${file}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
