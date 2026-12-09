// 画评测用的假账单截图：npm run make:statements（M5 第 3 小步）。只画一张：npm run make:statements -- ccb-2
// 把 evals/statements/cases.ts 里手写的每张账单画成手机网页，再用无界面的 Chrome 截成 iPhone 截图大小的图片
// （390×844 的屏幕、3 倍像素，和 iPhone 截图一样是 1170×2532），存到 evals/statements/png/。
// 版式照 docs/调研-银行账单截图.md 做；没查到的地方是猜的，在 cases.ts 里标了 guessed。
// 要有 Chrome：默认找 Linux 和 macOS 的常见位置，也可以用 CHROME_PATH 指定。

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  statementCases,
  type CaseRow,
  type StatementCase,
} from "../evals/statements/cases";
import type { Money } from "../lib/money";

const OUT = resolve("evals/statements/png");
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p): p is string => Boolean(p));

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const num = (m: Money) =>
  (m.amount / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const yuan = (m: Money) => `¥${num(m)}`;
const WEEK = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
const md = (date: string) => date.slice(5); // 11-24
const weekday = (date: string) =>
  WEEK[new Date(`${date}T12:00:00Z`).getUTCDay()];

const BASE_CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 390px; height: 844px; overflow: hidden; }
body { font-family: "PingFang SC", "Noto Sans CJK SC", "Noto Sans CJK TC", sans-serif; font-size: 14px; color: #1f2329; position: relative; }
.status { height: 47px; display: flex; justify-content: space-between; align-items: center; padding: 14px 28px 0; font-weight: 600; font-size: 15px; }
.status .icons { letter-spacing: 3px; font-size: 12px; }
.nav { height: 44px; display: flex; align-items: center; justify-content: center; position: relative; font-size: 17px; font-weight: 600; }
.nav .back { position: absolute; left: 14px; font-size: 26px; font-weight: 300; }
.muted { color: #8a8f99; }
.small { font-size: 12px; }
.banner { overflow: hidden; display: flex; flex-direction: column; }
.banner .ad { flex: 1; display: flex; flex-direction: column; justify-content: center; }
`;

// 最底下那行要正好被屏幕边缘从中间截断（像真截图那样，账单还没翻完）：
// 页面加载后量一下这行商户名在哪，把上面的活动横幅撑高，让屏幕底边正好切过商户名的一半
const FIT_SCRIPT = `<script>
const desc = document.querySelector(".cutrow .desc");
const banner = document.getElementById("banner");
if (desc && banner) {
  const box = desc.getBoundingClientRect();
  const gap = 844 - (box.top + box.height / 2);
  if (gap > 0) banner.style.height = banner.offsetHeight + gap + "px";
}
// 量一下：标准答案里的每一行都得整行在屏幕里（2026-12-09 的教训：icbc-1 最后一行整行掉出屏幕，标准答案却还算它）
const out = [...document.querySelectorAll(".row:not(.cutrow)")]
  .map((row, i) => (row.getBoundingClientRect().bottom > 844 ? i + 1 : 0))
  .filter(Boolean);
document.body.dataset.overflow = out.join(",");
</script>`;

function page(css: string, body: string): string {
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>${BASE_CSS}${css}</style></head><body>
<div class="status"><span>20:41</span><span class="icons">▮▮▮ ◔ ▭</span></div>${body}${FIT_SCRIPT}</body></html>`;
}

// ===== 建行：蓝色顶栏；每行左边商户和交易日（返现、还款只有记账日），右边人民币金额、下面小字原币 =====
function ccb(c: StatementCase): string {
  const h = c.header;
  const label = (r: Pick<CaseRow, "type">) =>
    r.type === "purchase" || r.type === "refund" ? "交易日" : "记账日";
  const row = (
    r: CaseRow | (Omit<CaseRow, "type"> & { label: string }),
    extra = "",
  ) => {
    const type = "type" in r ? r.type : "purchase";
    const credit = type !== "purchase" && type !== "other";
    return `<div class="row ${extra}">
  <div class="left"><div class="desc">${esc(r.description)}${type === "refund" ? '<span class="tag">退货</span>' : ""}</div>
  <div class="muted small">${"label" in r ? r.label : label(r as CaseRow)} ${md(r.date)}</div></div>
  <div class="right"><div class="amt ${type === "cashback" ? "green" : ""}">${credit ? "-" : ""}${yuan(r.amount)}</div>
  ${r.original ? `<div class="muted small">${r.original.currency} ${num(r.original)}</div>` : ""}</div></div>`;
  };
  // 按月分组，组头写年月（未出账单的表头没有年份，靠组头）
  const groups: string[] = [];
  let month = "";
  for (const r of c.rows) {
    const m = r.date.slice(0, 7);
    if (m !== month) {
      month = m;
      groups.push(
        `<div class="group">${m.slice(0, 4)}年${Number(m.slice(5))}月</div>`,
      );
    }
    groups.push(row(r));
  }
  const css = `
body { background: #f2f4f7; }
.top { background: linear-gradient(180deg,#1d4ba3,#2a63c8); color: #fff; padding-bottom: 14px; }
.top .status, .top .nav { color: #fff; }
.card { padding: 4px 20px 10px; font-size: 13px; opacity: .9; }
.tabs { display: flex; gap: 28px; padding: 0 20px; font-size: 15px; }
.tabs span { padding-bottom: 6px; opacity: .7; } .tabs .on { opacity: 1; border-bottom: 2px solid #fff; font-weight: 600; }
.sum { margin: 12px 16px 0; background: #fff; color: #1f2329; border-radius: 10px; padding: 12px 14px; display: grid; grid-template-columns: 1fr 1fr; row-gap: 6px; }
.sum b { font-size: 20px; } .period { padding: 10px 20px 0; font-size: 13px; }
.list { margin: 10px 12px; background: #fff; border-radius: 10px; padding: 0 12px; }
.group { padding: 10px 2px 4px; font-size: 12px; color: #8a8f99; }
.row { display: flex; justify-content: space-between; gap: 10px; padding: 9px 2px; border-bottom: 1px solid #eef0f3; }
.desc { font-size: 14px; font-weight: 500; line-height: 1.3; }
.tag { margin-left: 6px; font-size: 11px; color: #d4380d; border: 1px solid #ffbb96; border-radius: 3px; padding: 0 3px; }
.right { text-align: right; white-space: nowrap; } .amt { font-size: 15px; font-weight: 600; } .green { color: #389e0d; }
.ad { margin: 10px 12px 0; padding: 10px 14px; border-radius: 10px; background: #fff4e5; color: #ad6800; font-size: 13px; }`;
  return page(
    css,
    `<div class="top"><div class="nav" style="color:#fff"><span class="back">‹</span>信用卡账单</div>
<div class="card">${esc(h.card)}</div>
<div class="tabs"><span class="${h.tab === "已出账单" ? "on" : ""}">已出账单</span><span class="${h.tab === "未出账单" ? "on" : ""}">未出账单</span></div>
${h.due ? `<div class="sum"><div><div class="muted small">本期应还</div><b>${h.due}</b></div><div><div class="muted small">最低还款</div><b>${h.minDue}</b></div><div class="small muted">到期还款日 ${h.dueDate}</div><div class="small muted">可用额度 ${h.limit}</div></div>` : `<div class="sum"><div class="small muted">可用额度</div><div style="text-align:right"><b>${h.limit}</b></div></div>`}
<div class="period">${esc(h.period)}</div></div>
<div class="banner" id="banner"><div class="ad">境外消费笔笔返现 · 最高 5% · 去看看 ›</div></div>
<div class="list">${groups.join("")}${c.cut ? row(c.cut, "cutrow") : ""}</div>`,
  );
}

// ===== 工行：白底红色点缀；顶上币种切换（澳元选中）；按日期分组；支出"-"、收入"+"，金额不写币种 =====
function icbc(c: StatementCase): string {
  const h = c.header;
  const sub: Record<CaseRow["type"], string> = {
    purchase: "POS支出",
    cashback: "收入",
    refund: "退货",
    repayment: "还款",
    other: "手续费",
  };
  const row = (
    r: CaseRow | (Omit<CaseRow, "type"> & { label: string }),
    extra = "",
  ) => {
    const type = "type" in r ? r.type : "purchase";
    const label =
      "label" in r
        ? r.label
        : type === "purchase" && /ONLINE/.test(r.description)
          ? "网上支出"
          : sub[type];
    const plus =
      type === "cashback" || type === "refund" || type === "repayment";
    return `<div class="row ${extra}"><div><div class="desc">${esc(r.description)}</div><div class="muted small">${label}</div></div>
<div class="amt ${plus ? "red" : ""}">${plus ? "+" : "-"}${num(r.amount)}</div></div>`;
  };
  const parts: string[] = [];
  let day = "";
  for (const r of c.rows) {
    if (r.date !== day) {
      day = r.date;
      parts.push(
        `<div class="day">${r.date.slice(0, 4)}年${r.date.slice(5, 7)}月${r.date.slice(8)}日 ${weekday(r.date)}</div>`,
      );
    }
    parts.push(row(r));
  }
  const css = `
body { background: #fff; }
.card { text-align: center; font-size: 13px; color: #8a8f99; margin-top: -4px; }
.cur { display: flex; justify-content: center; gap: 8px; margin: 12px 0 8px; }
.cur span { padding: 4px 14px; border-radius: 14px; background: #f3f4f6; font-size: 13px; } .cur .on { background: #c7000b; color: #fff; }
.tabs { display: flex; justify-content: center; gap: 40px; font-size: 15px; border-bottom: 1px solid #eee; }
.tabs span { padding: 8px 0; color: #8a8f99; } .tabs .on { color: #c7000b; border-bottom: 2px solid #c7000b; font-weight: 600; }
.sum { padding: 10px 20px; background: #fff7f7; display: flex; justify-content: space-between; align-items: flex-end; }
.sum b { font-size: 22px; color: #c7000b; }
.period { padding: 8px 20px; font-size: 13px; color: #8a8f99; }
.day { background: #f7f7f8; padding: 4px 20px; font-size: 12px; color: #8a8f99; }
.row { display: flex; justify-content: space-between; align-items: center; padding: 8px 20px; border-bottom: 1px solid #f0f0f0; }
.desc { font-size: 15px; } .amt { font-size: 16px; font-weight: 600; } .red { color: #c7000b; }
.ad { margin: 10px 16px 2px; padding: 9px 12px; border-radius: 8px; background: #fff1f0; color: #c7000b; font-size: 13px; }`;
  return page(
    css,
    `<div class="nav"><span class="back">‹</span>账单明细</div>
<div class="card">${esc(h.card)}</div>
<div class="cur"><span>人民币</span><span class="on">澳元</span><span>美元</span></div>
<div class="tabs"><span class="${h.tab === "已出账单" ? "on" : ""}">已出账单</span><span class="${h.tab === "未出账单" ? "on" : ""}">未出账单</span></div>
${h.due ? `<div class="sum"><div><div class="small muted">本期应还</div><b>${h.due}</b></div><div class="small muted">到期还款日 ${h.dueDate}<br>可用额度 ${h.limit}</div></div>` : `<div class="sum"><div class="small muted">可用额度</div><b style="font-size:18px">${h.limit}</b></div>`}
<div class="banner" id="banner"><div class="ad">爱购全球 · 境外消费返现进行中 ›</div></div>
<div class="period">${esc(h.period)}</div>
${parts.join("")}
${c.cut ? row(c.cut, "cutrow") : ""}`,
  );
}

// ===== 中行：灰底白卡片；每行左边日期（年/月/日），中间商户和小标签，右边"AUD 金额"，返还、还款带"-" =====
function boc(c: StatementCase): string {
  const h = c.header;
  const tag: Record<CaseRow["type"], string> = {
    purchase: "Apple Pay",
    cashback: "返现",
    refund: "退款",
    repayment: "还款",
    other: "手续费",
  };
  const slash = (d: string) => d.replace(/-/g, "/");
  const row = (
    r: CaseRow | (Omit<CaseRow, "type"> & { label: string }),
    extra = "",
  ) => {
    const type = "type" in r ? r.type : "purchase";
    const minus =
      type === "cashback" || type === "refund" || type === "repayment";
    return `<div class="row ${extra}"><div class="date muted small">${slash(r.date)}</div>
<div class="mid"><div class="desc">${esc(r.description)}</div><span class="pill">${"label" in r ? r.label : tag[type]}</span></div>
<div class="amt ${minus ? "blue" : ""}">${minus ? "-" : ""}${r.amount.currency} ${num(r.amount)}</div></div>`;
  };
  const css = `
body { background: #f0f1f5; }
.head { background: #fff; padding-bottom: 12px; }
.card { padding: 2px 20px 10px; font-size: 13px; color: #555; }
.tabs { display: flex; gap: 10px; padding: 0 20px; }
.tabs span { padding: 5px 14px; border-radius: 6px; background: #f0f1f5; font-size: 13px; } .tabs .on { background: #b81c22; color: #fff; }
.sum { margin: 10px 14px 0; padding: 12px 16px; border-radius: 10px; background: linear-gradient(135deg,#b81c22,#d8453f); color: #fff; }
.sum b { font-size: 22px; } .sum .line { font-size: 12px; opacity: .9; margin-top: 4px; }
.period { padding: 10px 20px 6px; font-size: 13px; color: #555; }
.list { margin: 0 12px; background: #fff; border-radius: 10px; }
.row { display: grid; grid-template-columns: 78px 1fr auto; gap: 8px; align-items: center; padding: 11px 12px; border-bottom: 1px solid #f1f1f1; }
.desc { font-size: 14px; } .pill { display: inline-block; margin-top: 3px; font-size: 10px; color: #8a8f99; background: #f5f5f7; border-radius: 3px; padding: 0 4px; }
.amt { font-size: 14px; font-weight: 600; white-space: nowrap; } .blue { color: #1d5bbf; }
.ad { margin: 10px 12px 0; padding: 10px 14px; border-radius: 10px; background: #fff; color: #b81c22; font-size: 13px; }`;
  return page(
    css,
    `<div class="head"><div class="nav"><span class="back">‹</span>查账</div>
<div class="card">${esc(h.card)}</div>
<div class="tabs"><span class="${h.tab === "已出账单" ? "on" : ""}">已出账单</span><span class="${h.tab === "未出账单" ? "on" : ""}">未出账单</span></div>
${h.due ? `<div class="sum"><div class="small">本期应还款额</div><b>${h.due}</b><div class="line">最低还款额 ${h.minDue} · 到期还款日 ${h.dueDate?.replace(/-/g, "/")}</div></div>` : `<div class="sum"><div class="small">可用额度</div><b>${h.limit}</b></div>`}</div>
<div class="banner" id="banner"><div class="ad">跨境消费有礼 · 消费金明细 ›</div></div>
<div class="period">${esc(h.period)}</div>
<div class="list">${c.rows.map((r) => row(r)).join("")}${c.cut ? row(c.cut, "cutrow") : ""}</div>`,
  );
}

const TEMPLATE = { 建设银行: ccb, 工商银行: icbc, 中国银行: boc };

function main() {
  const chrome = CHROME_CANDIDATES.find((p) => existsSync(p));
  if (!chrome) {
    console.error("没找到 Chrome，用 CHROME_PATH 指定它的位置");
    process.exit(1);
  }
  mkdirSync(OUT, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "statements-"));
  const only = process.argv[2];
  for (const c of statementCases) {
    if (only && c.id !== only) continue;
    const html = join(work, `${c.id}.html`);
    writeFileSync(html, TEMPLATE[c.bank](c));
    const png = join(OUT, `${c.id}.png`);
    // 先量：有标准答案里的行掉出屏幕，就停下来，不画（不然标准答案和图对不上，评测会冤枉模型）
    const dom = execFileSync(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--window-size=390,844",
        "--dump-dom",
        `file://${html}`,
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const overflow = dom.match(/data-overflow="([^"]*)"/)?.[1] ?? "?";
    if (overflow !== "") {
      console.error(
        `✗ ${c.id}：第 ${overflow} 行超出了屏幕，标准答案里的行必须整行看得见。改版式或少放几行`,
      );
      process.exitCode = 1;
      continue;
    }
    execFileSync(
      chrome,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--hide-scrollbars",
        "--force-device-scale-factor=3",
        "--window-size=390,844",
        `--screenshot=${png}`,
        `file://${html}`,
      ],
      { stdio: "ignore" },
    );
    console.log(
      `● ${c.id}（${c.split}）${c.bank}：${c.rows.length} 行 → ${png}`,
    );
  }
}

main();
