// 试跑进度联动（M4 第 4 小步）：npm run try:progress
// 像快捷指令一样往本机跑着的 dev server 发几笔 Apple Pay 和银行短信，再读交易页的数据，
// 把每笔的返现说明和活动进度打出来，对照下面每笔后面写的"应该"。
// 短信是按 docs/调研-银行短信格式.md 的脱敏格式编的（尾号、金额都是假的）。
// 有一家店不在常见商户表里，会交给 DeepSeek 猜类别（要 .env.local 里的 DEEPSEEK_API_KEY，花费不到 0.001 美元）。
// 先在另一个终端用单独的空文件启动 dev server，免得测试数据混进你自己的记录：
//   CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run dev
// 口令从 .env.local 的 CARD_PILOT_INGEST_TOKEN 读，脚本不会把它打印出来。

import { appToday } from "../lib/dates";
import { formatMoney, type Money } from "../lib/money";

export {}; // 让这个脚本自成一个模块（几个试跑脚本里的变量名不会互相冲突）

const BASE = process.env.CARD_PILOT_BASE_URL ?? "http://localhost:3000";

try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_INGEST_TOKEN ?? "";
// 和 dev server 用同一个"今天"（设了演示日期就用演示日期），交易都记在这一天
const today = appToday();
const [, month, day] = today.split("-").map(Number);
const at = (hhmm: string) => `${today}T${hhmm}:00+11:00`;

const CASES: { label: string; path: string; body: Record<string, unknown> }[] =
  [
    {
      label: "Apple Pay：建行卡在 Coles 付 A$58.00（超市：5% + 1%）",
      path: "apple-pay",
      body: {
        card: "建设银行 畅享留学白金卡",
        merchant: "Coles",
        amount: "A$58.00",
        time: at("09:10"),
      },
    },
    {
      label: "建行短信，同一笔（对上，改成已确认）",
      path: "sms",
      body: {
        text: `【建设银行】您尾号2046的龙卡信用卡${month}月${day}日06:10在COLES 0123 STH MELBOUR消费/预付款58.00澳元。`,
        time: at("09:11"),
      },
    },
    {
      label:
        "Apple Pay：建行卡在 Tiny Dumpling House 付 A$23.50（不在商户表里，交给 DeepSeek 猜类别）",
      path: "apple-pay",
      body: {
        card: "建设银行 畅享留学白金卡",
        merchant: "Tiny Dumpling House",
        amount: "A$23.50",
        time: at("12:30"),
      },
    },
    {
      label:
        "Apple Pay：中行卡在 Aldi 付 A$18.20（线下 3%；短信还没到，待确认）",
      path: "apple-pay",
      body: {
        card: "中国银行 长城卓隽",
        merchant: "Aldi",
        amount: "A$18.20",
        time: at("17:40"),
      },
    },
    {
      label: "建行退货短信 A$20.00（找到 Coles 那笔，按比例扣回）",
      path: "sms",
      body: {
        text: `【建设银行】您尾号2046的龙卡信用卡${month}月${day}日15:00在COLES 0123 STH MELBOUR退货20.00澳元。`,
        time: at("18:00"),
      },
    },
    {
      label: "工行短信：Kmart A$85.30（工行 2%，要不要报名没写清楚）",
      path: "sms",
      body: {
        text: `您尾号7731信用卡${month}月${day}日16:20POS支出(消费KMART 1234 MELBOURNE)85.30澳大利亚元。【工商银行】`,
        time: at("19:20"),
      },
    },
  ];

interface PageData {
  demo: boolean;
  transactions: {
    merchant: string;
    spend: Money;
    refund?: boolean;
    status: string;
    cashbackNote: string;
  }[];
  progress: {
    campaignTitle: string;
    earned: Money;
    pending?: Money;
    cap?: Money;
    capLabel?: string;
    periodLabel?: string;
    spent: Money;
  }[];
}

const STATUS: Record<string, string> = {
  pending: "待确认",
  confirmed: "已确认",
  reconciled: "已核对",
};

async function main() {
  if (token.length < 32)
    console.log(
      "提醒：.env.local 里的 CARD_PILOT_INGEST_TOKEN 没配或短于 32 个字符，接口会回 503\n",
    );
  console.log(`今天按 ${today} 算\n`);
  for (const c of CASES) {
    const started = Date.now();
    const res = await fetch(`${BASE}/api/ingest/${c.path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(c.body),
    });
    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    console.log(
      `── ${c.label}\n   ${res.status}  ${String(body.message ?? body.error ?? "")}  ${Date.now() - started}ms`,
    );
  }

  const page = (await (
    await fetch(`${BASE}/api/transactions`, { cache: "no-store" })
  ).json()) as PageData;
  if (page.demo) {
    console.log("\n交易页还是示例数据：上面几笔没记进去，看看是不是口令没配");
    return;
  }
  console.log("\n===== 交易页：每笔的返现说明 =====");
  for (const t of page.transactions)
    console.log(
      `${t.merchant}  ${t.refund ? "−" : ""}${formatMoney(t.spend)}  ${STATUS[t.status] ?? t.status}\n   ${t.cashbackNote}`,
    );
  console.log("\n===== 交易页：活动进度 =====");
  for (const p of page.progress)
    console.log(
      `${p.campaignTitle}\n   ${p.periodLabel ?? ""}已返 ${formatMoney(p.earned)}` +
        `${p.pending ? `（含待确认 ${formatMoney(p.pending)}）` : ""}` +
        `${p.cap ? ` / ${p.capLabel ?? "上限"} ${formatMoney(p.cap)}` : " / 不设上限"}` +
        `，已刷 ${formatMoney(p.spent)}`,
    );
}

main().catch((error) => {
  console.error(
    `连不上 ${BASE}：dev server 起来了吗？`,
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
