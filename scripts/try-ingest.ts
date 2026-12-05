// 试跑记账接口：npm run try:ingest
// 像 iOS 快捷指令一样，往本机跑着的 dev server 发几笔交易，把每次的回复打出来。
// 先在另一个终端用单独的文件启动 dev server，免得测试数据混进你自己的记录：
//   CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run dev
// 口令从 .env.local 的 CARD_PILOT_INGEST_TOKEN 读，脚本不会把它打印出来。

export {}; // 让这个脚本自成一个模块（几个试跑脚本里的变量名不会互相冲突）

const BASE = process.env.CARD_PILOT_BASE_URL ?? "http://localhost:3000";

try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_INGEST_TOKEN ?? "";

const now = "2026-12-05T19:52:10+11:00";
const CASES: {
  label: string;
  body: Record<string, unknown>;
  token?: string;
}[] = [
  {
    label: "正常一笔",
    body: {
      card: "建设银行 畅享留学白金卡",
      merchant: "Coles",
      amount: "A$58.00",
      time: now,
    },
  },
  {
    label: "一分钟后同一笔又发了一次（应该算重复）",
    body: {
      card: "建设银行 畅享留学白金卡",
      merchant: "Coles",
      amount: "A$58.00",
      time: "2026-12-05T19:53:00+11:00",
    },
  },
  {
    label: "认不出的卡名",
    body: {
      card: "Visa Debit",
      merchant: "Lune",
      amount: "$12.50",
      time: now,
    },
  },
  {
    label: "退款",
    body: {
      card: "ICBC Visa Gold",
      merchant: "JB Hi-Fi",
      amount: "-A$199.00",
      time: now,
    },
  },
  {
    label: "卡名里有卡号（应该拒收）",
    body: {
      card: "4123 4567 8901 2345",
      merchant: "Coles",
      amount: "A$58.00",
      time: now,
    },
  },
  {
    label: "口令错（应该 401）",
    token: "wrong-token",
    body: { card: "中行", merchant: "Coles", amount: "A$1.00", time: now },
  },
];

async function main() {
  if (token.length < 32)
    console.log(
      "提醒：.env.local 里的 CARD_PILOT_INGEST_TOKEN 没配或短于 32 个字符，接口会回 503\n",
    );
  for (const c of CASES) {
    const res = await fetch(`${BASE}/api/ingest/apple-pay`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${c.token ?? token}`,
      },
      body: JSON.stringify(c.body),
    });
    const body = (await res.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    console.log(
      `── ${c.label}\n   ${res.status}  ${String(body.message ?? body.error ?? "")}${body.cardId !== undefined ? `  （卡：${body.cardId ?? "没认出"}）` : ""}`,
    );
  }
}

main().catch((error) => {
  console.error(
    `连不上 ${BASE}：dev server 起来了吗？`,
    error instanceof Error ? error.message : error,
  );
  process.exit(1);
});
