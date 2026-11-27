// 卡库体检命令：npm run check:cards
// 可选参数：--dir 指定数据目录（默认 data/cards），--today 指定"今天"（默认墨尔本当天日期）
// 有错误时以非零状态退出，方便以后接进提交前检查。

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { checkLibrary } from "../lib/card-check";
import { melbourneToday } from "../lib/dates";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (e) {
    console.error(`✗ 读不了 ${path}：${(e as Error).message}`);
    process.exit(1);
  }
}

const dir = arg("dir") ?? join(process.cwd(), "data/cards");
const today = arg("today") ?? melbourneToday();

const report = checkLibrary(
  readJson(join(dir, "cards.json")),
  readJson(join(dir, "campaigns.json")),
  today,
);

const section = (title: string, mark: string, lines: string[]) => {
  if (lines.length === 0) return;
  console.log(`\n${title}（${lines.length}）`);
  for (const line of lines) console.log(`  ${mark} ${line}`);
};

const counted = report.perCard.length > 0; // 格式没通过时数不出条数，不显示 0 免得误会
console.log(
  `卡库体检 · ${today}` +
    (counted ? ` · ${report.counts.cards} 张卡、${report.counts.campaigns} 条活动` : ""),
);
section("必须改", "✗", report.errors);
section("该处理", "⚠", report.warnings);
section("待确认", "?", report.pending);
if (report.community.length > 0) {
  console.log(`\n社区来源（${report.community.length}）：演示数据，界面标"仅供参考"，有官方来源后替换`);
  console.log(`  ${report.community.join("、")}`);
}

if (report.perCard.length > 0) {
  console.log("\n每张卡今天能参加的活动");
  for (const { name, active } of report.perCard) {
    console.log(`  ${name}：${active.length > 0 ? active.join("、") : "暂无"}`);
  }
}

console.log(report.errors.length === 0 ? "\n结论：通过" : "\n结论：不通过，先改“必须改”里的问题");
process.exit(report.errors.length === 0 ? 0 : 1);
