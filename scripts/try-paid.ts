// 试跑"刚刚刷了"（M4 第 5 小步）：npm run try:paid
// 准备三种情况，然后读交易页的数据打出来：
// 1. 今天 Apple Pay 记了一笔 Coles A$58.00：之后在对话里说"刚刚在 Coles 刷了 58"，应该说已经记上了、返多少、额度还剩多少；
// 2. 对话里说过的一笔 A$12.50，Apple Pay 接着来了：应该合成一笔，来源"对话 + Apple Pay"；
// 3. 对话里说过的一笔 A$33.30，过了 49 小时还没对上：交易页应该出现"待匹配"。
// 第 2、3 种是直接写进测试文件模拟"对话里说过"（第 3 种要把时间往前拨，等不了 48 小时），所以必须用测试文件跑：
//   CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run dev
//   CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run try:paid
// 口令从 .env.local 的 CARD_PILOT_INGEST_TOKEN 读，脚本不会把它打印出来。

import { noteClaim } from "../lib/transactions/claims";
import { localDateTime } from "../lib/transactions/parse";
import { FileTransactionStore } from "../lib/transactions/store";
import { OWNER_ID } from "../lib/transactions/types";

export {}; // 让这个脚本自成一个模块（几个试跑脚本里的变量名不会互相冲突）

const BASE = process.env.CARD_PILOT_BASE_URL ?? "http://localhost:3000";
const FILE = process.env.CARD_PILOT_TX_FILE ?? "";

try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_INGEST_TOKEN ?? "";

// 手机本地时间（墨尔本），几分钟前
const phoneTime = (minutesAgo: number) => {
  const { date, time } = localDateTime(
    undefined,
    new Date(Date.now() - minutesAgo * 60_000),
  );
  return `${date}T${time}:00+11:00`;
};

async function applePay(label: string, body: Record<string, unknown>) {
  const res = await fetch(`${BASE}/api/ingest/apple-pay`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  console.log(
    `── ${label}\n   ${res.status}  ${String(data.message ?? data.error ?? "")}`,
  );
}

async function main() {
  // 只往测试文件里写，免得假数据混进你自己的记录
  if (!/try/.test(FILE)) {
    console.log(
      "要用测试文件跑：CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run try:paid（dev server 也用同一个文件启动）",
    );
    process.exit(1);
  }
  if (token.length < 32)
    console.log(
      "提醒：.env.local 里的 CARD_PILOT_INGEST_TOKEN 没配或短于 32 个字符，接口会回 503\n",
    );
  const store = new FileTransactionStore(FILE);
  let n = 0;
  const newId = () => `try-claim-${Date.now()}-${++n}`;

  await applePay("1. Apple Pay：建行卡在 Coles 付 A$58.00（之后在对话里问）", {
    card: "建设银行 畅享留学白金卡",
    merchant: "Coles",
    amount: "A$58.00",
    time: phoneTime(5),
  });

  await noteClaim(
    store,
    OWNER_ID,
    { amount: { amount: 1250, currency: "AUD" }, merchant: "Lune" },
    new Date(Date.now() - 3 * 60_000),
    newId,
  );
  console.log("── 2. 模拟对话里说过：刚刚在 Lune 刷了 12.5");
  await applePay(
    "   接着 Apple Pay 来了 Lune Croissanterie A$12.50（应该对上）",
    {
      card: "中国银行 长城卓隽",
      merchant: "Lune Croissanterie",
      amount: "A$12.50",
      time: phoneTime(2),
    },
  );

  await noteClaim(
    store,
    OWNER_ID,
    { amount: { amount: 3330, currency: "AUD" }, merchant: "Brunetti" },
    new Date(Date.now() - 49 * 3_600_000),
    newId,
  );
  console.log(
    "── 3. 模拟 49 小时前对话里说过：在 Brunetti 刷了 33.3，一直没对上",
  );

  const page = (await (
    await fetch(`${BASE}/api/transactions`, { cache: "no-store" })
  ).json()) as {
    transactions: {
      merchant: string;
      sources?: string[];
      status: string;
      unmatched?: boolean;
      cashbackNote: string;
    }[];
  };
  const SOURCE: Record<string, string> = {
    apple_pay: "Apple Pay",
    sms: "短信",
    manual: "手动",
    chat: "对话",
  };
  console.log("\n===== 交易页 =====");
  for (const t of page.transactions)
    console.log(
      `${t.merchant} · ${(t.sources ?? []).map((s) => SOURCE[s] ?? s).join(" + ")} · ${t.unmatched ? "待匹配" : t.status}\n   ${t.cashbackNote}`,
    );
}

main().catch((error) => {
  console.error(
    `连不上 ${BASE}：dev server 起来了吗？`,
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
