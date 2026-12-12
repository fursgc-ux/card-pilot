// 用真模型把核对整条走一遍：npm run try:reconcile（M5 第 4 小步）
// 拿评测用的假截图 ccb-1（建行 11 月账单，调试集），像网页一样先压成 JPEG，交给 /api/reconcile 同一套代码：
// DeepSeek 读截图 → 合成一份 → 和交易记录逐笔对 → 出报告。交易记录是这里临时编的，放在内存里，不碰你的真实记录。
// 编的记录故意少一笔（UBER，应该报"漏记"）、多一笔（Kmart，应该报"账单上没有"），其余几笔应该都对上。
// 第二遍把同一张截图传两次，模拟往下滑着截、两张重叠：合起来不该多出行。
// 第三遍按报告确认（M5 第 5 小步）：漏记的补上、账单上没有的删掉、返现没到的选"还没到账"，看记录改得对不对，同一份确认两次要被拒绝。
// 要 .env.local 里的 DEEPSEEK_API_KEY；读三次截图，大约 US$0.002。

import { readFileSync } from "node:fs";
import sharp from "sharp";
import { campaigns } from "../lib/cards";
import { fallbackFx } from "../lib/fx";
import { formatMoney } from "../lib/money";
import { allowedDecisions, needsConfirm } from "../lib/reconcile";
import { handleApply, handleReconcile } from "../lib/statement/http";
import { STATEMENT_PROVIDER, statementReader } from "../lib/statement/read";
import { ownerCards, ownerProgressContext } from "../lib/transactions/owner";
import { MemoryTransactionStore } from "../lib/transactions/store";
import type { Transaction } from "../lib/transactions/types";
import type {
  ReconcileDecision,
  ReconcileItem,
  ReconcileReport,
} from "../lib/types";

try {
  process.loadEnvFile(".env.local");
} catch {}
(globalThis as { AI_SDK_LOG_WARNINGS?: boolean }).AI_SDK_LOG_WARNINGS = false;
if (!process.env.DEEPSEEK_API_KEY) {
  console.error(".env.local 里没有 DEEPSEEK_API_KEY");
  process.exit(1);
}

const CCB = "ccb-study-visa-platinum";
const NOW = new Date("2026-11-26T09:00:00Z");

let n = 0;
function record(
  merchant: string,
  aud: number,
  date: string,
  kind: "purchase" | "refund" = "purchase",
): Transaction {
  n += 1;
  return {
    id: `demo-${n}`,
    userId: "owner",
    cardId: CCB,
    cardLabel: "建设银行 畅享留学白金卡",
    merchant,
    amount: { amount: aud, currency: "AUD" },
    localDate: date,
    localTime: "12:00",
    kind,
    source: "apple_pay",
    seenBy: ["apple_pay"],
    status: "confirmed",
    history: [{ at: `${date}T01:00:00Z`, what: "试跑编的" }],
  };
}

// 截图上有的：PAFU、DELICIOUS FOODCRAFT、Woolworths 一笔消费一笔退款、UBER（故意不记）；截图上没有的：Kmart
const records = [
  record("PAFU", 1600, "2026-11-20"),
  record("Delicious Foodcraft", 1707, "2026-11-15"),
  record("Woolworths", 4210, "2026-11-12"),
  record("Woolworths", 400, "2026-11-10", "refund"),
  record("Kmart", 1200, "2026-11-18"),
];
const expect: Record<string, ReconcileItem["result"] | "对上"> = {
  PAFU: "对上",
  "Delicious Foodcraft": "对上",
  Woolworths: "对上",
  Kmart: "record_only",
};

let last: MemoryTransactionStore | null = null; // 最近一遍用的记录，第三遍在它上面确认

async function run(copies: number): Promise<ReconcileReport | null> {
  const png = readFileSync("evals/statements/png/ccb-1.png");
  const jpeg = await sharp(png)
    .flatten({ background: "#fff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  const form = new FormData();
  form.set("cardId", CCB);
  for (let i = 0; i < copies; i++)
    form.append(
      "images",
      new File([new Uint8Array(jpeg)], `screen-${i + 1}.jpg`, {
        type: "image/jpeg",
      }),
    );
  const store = new MemoryTransactionStore();
  for (const r of records) await store.add(structuredClone(r));
  last = store;
  const started = Date.now();
  const response = await handleReconcile(
    new Request("http://localhost/api/reconcile", {
      method: "POST",
      body: form,
    }),
    {
      read: statementReader(STATEMENT_PROVIDER, (e) =>
        console.error("  读截图出错：", String(e).split("\n")[0].slice(0, 200)),
      ),
      store,
      userId: "owner",
      cardIds: ownerCards().map((c) => c.id),
      progress: ownerProgressContext("2026-11-26", fallbackFx),
      campaigns,
      now: NOW,
      newId: () => "demo-report",
    },
  );
  const body = await response.json();
  console.log(
    `  ${((Date.now() - started) / 1000).toFixed(1)} 秒 · HTTP ${response.status}`,
  );
  if (!body.ok) {
    console.log(`  ✗ 没出报告：${body.error}`);
    return null;
  }
  return body.report as ReconcileReport;
}

const LABEL: Record<ReconcileItem["result"], string> = {
  match: "一致",
  mismatch: "返现对不上",
  missing_record: "漏记",
  record_only: "账单上没有",
};

function show(report: ReconcileReport) {
  console.log(
    `  ${report.period} · 预计返 ${formatMoney(report.totals!.expected)} · 实际返 ${formatMoney(report.totals!.actual)}`,
  );
  for (const i of report.items)
    console.log(
      `  ${i.date} ${i.merchant} ${formatMoney(i.spend)} → ${LABEL[i.result]}：${i.note}`,
    );
  for (const e of report.extras ?? []) console.log(`  另外：${e}`);
}

function judge(report: ReconcileReport): number {
  let bad = 0;
  const say = (ok: boolean, text: string) => {
    if (!ok) bad += 1;
    console.log(`  ${ok ? "✓" : "✗"} ${text}`);
  };
  for (const [merchant, want] of Object.entries(expect)) {
    const got = report.items.filter((i) => i.txId && i.merchant === merchant);
    const ok =
      want === "对上"
        ? got.length > 0 &&
          got.every((i) => i.result === "match" || i.result === "mismatch")
        : got.length === 1 && got[0].result === want;
    say(ok, `${merchant}：${want === "对上" ? "和账单对上" : LABEL[want]}`);
  }
  const missing = report.items.filter((i) => i.result === "missing_record");
  say(
    missing.length === 1 && /UBER/i.test(missing[0].merchant),
    "只有 UBER 一笔报漏记",
  );
  return bad;
}

async function main() {
  let bad = 0;
  console.log("第一遍：传一张截图");
  const one = await run(1);
  if (!one) process.exit(1);
  show(one);
  bad += judge(one);

  console.log("\n第二遍：同一张传两次（模拟两张截图重叠）");
  const two = await run(2);
  if (!two) process.exit(1);
  bad += judge(two);
  const same = two.items.length === one.items.length;
  if (!same) bad += 1;
  console.log(
    `  ${same ? "✓" : "✗"} 合起来没多出行（${one.items.length} → ${two.items.length} 项）`,
  );

  console.log(
    '\n第三遍：按报告确认（第 5 小步回流）：漏记的补上，账单上没有的删掉，返现没到的选"还没到账"',
  );
  const store = last!;
  const decisions: Record<string, ReconcileDecision> = {};
  for (const item of two.items.filter(needsConfirm))
    decisions[item.id] =
      item.result === "missing_record"
        ? "add"
        : item.result === "record_only"
          ? "remove"
          : allowedDecisions(item)[0]; // 返少了是"还没到账"，返多了是"知道了"
  const apply = () =>
    handleApply(
      new Request("http://localhost/api/reconcile/apply", {
        method: "POST",
        body: JSON.stringify({ id: "demo-report", decisions }),
      }),
      {
        store,
        userId: "owner",
        userCards: ownerCards(),
        now: NOW,
        newId: () => `demo-added-${Math.random().toString(36).slice(2, 8)}`,
      },
    );
  const response = await apply();
  const body = await response.json();
  for (const line of body.lines ?? []) console.log(`  ${line}`);
  const after = await store.list("owner");
  const say = (ok: boolean, text: string) => {
    if (!ok) bad += 1;
    console.log(`  ${ok ? "✓" : "✗"} ${text}`);
  };
  say(response.status === 200, `确认成功（HTTP ${response.status}）`);
  say(
    after.some((t) => t.source === "statement" && /UBER/i.test(t.merchant)),
    "UBER 补进了记录，来源是账单补记",
  );
  say(!after.some((t) => t.merchant === "Kmart"), "Kmart 删掉了");
  const refund = after.find((t) => t.kind === "refund");
  say(refund?.status === "reconciled", "退款那笔标成已核对");
  say(
    after
      .filter((t) => t.kind === "purchase" && t.source !== "statement")
      .every((t) => t.checked?.outcome === "not_yet"),
    '返现没到的几笔记成"核对过，返现还没到"',
  );
  const again = await apply();
  say(
    again.status === 409,
    `同一份再确认一次被拒绝（HTTP ${again.status}），不会补两遍`,
  );

  console.log(bad === 0 ? "\n全部通过" : `\n${bad} 项没通过`);
  process.exit(bad === 0 ? 0 : 1);
}

main();
