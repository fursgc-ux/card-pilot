// 试跑银行短信记账：npm run try:sms
// 像 iOS 快捷指令一样，往本机跑着的 dev server 先发一笔 Apple Pay，再发几条银行短信，把每次的回复打出来。
// 短信用的是 docs/调研-银行短信格式.md 里脱敏过的格式（尾号、金额都是改过的）。
// 有一条故意换了格式，规则认不出，会交给 DeepSeek 读（要 .env.local 里的 DEEPSEEK_API_KEY，花费不到 0.001 美元）。
// 先在另一个终端用单独的文件启动 dev server，免得测试数据混进你自己的记录：
//   CARD_PILOT_TX_FILE=data/private/transactions-try.json npm run dev
// 口令从 .env.local 的 CARD_PILOT_INGEST_TOKEN 读，脚本不会把它打印出来。

export {}; // 让这个脚本自成一个模块（几个试跑脚本里的变量名不会互相冲突）

const BASE = process.env.CARD_PILOT_BASE_URL ?? "http://localhost:3000";

try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_INGEST_TOKEN ?? "";
const at = (hhmm: string) => `2026-12-05T${hhmm}:00+11:00`;

const CASES: { label: string; path: string; body: Record<string, unknown> }[] =
  [
    {
      label: "Apple Pay：中行卡在 Aldi 付 A$18.20",
      path: "apple-pay",
      body: {
        card: "中国银行 长城卓隽",
        merchant: "Aldi",
        amount: "A$18.20",
        time: at("19:50"),
      },
    },
    {
      label: "中行短信，同一笔（应该对上、改成已确认）",
      path: "sms",
      body: {
        text: "您的信用卡5520VISA Apple Pay于2026年12月05日，在ALDI S消费AUD18.20元。【中国银行】",
        time: at("19:51"),
      },
    },
    {
      label: "同一条短信又发了一次（应该算重复）",
      path: "sms",
      body: {
        text: "您的信用卡5520VISA Apple Pay于2026年12月05日，在ALDI S消费AUD18.20元。【中国银行】",
        time: at("19:52"),
      },
    },
    {
      label:
        "建行短信，没有 Apple Pay 记录（应该新建、已确认；可用额度不保存）",
      path: "sms",
      body: {
        text: "【建设银行】您尾号2046的龙卡信用卡12月05日07:52在WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU消费/预付款7.40澳元，当前可用额度12345.67元。实际消费金额以入账结算币种金额为准。",
        time: at("10:52"),
      },
    },
    {
      label: "中行预授权（应该新建、待确认）",
      path: "sms",
      body: {
        text: "您的信用卡5520VISA Apple Pay于2026年12月05日myki t预授权AUD2.80元，以最终入账为准【中国银行】",
        time: at("08:15"),
      },
    },
    {
      label: "工行短信：Coles 消费 A$85.00（应该新建、已确认）",
      path: "sms",
      body: {
        text: "您尾号7731信用卡12月05日12:00POS支出(消费COLES 0123 STH MELBOUR)85.00澳大利亚元。【工商银行】",
        time: at("12:00"),
      },
    },
    {
      label:
        "工行返利短信 A$1.70，就是上面那笔的 2%（应该配上、标已核对，M5 第 2 小步）",
      path: "sms",
      body: {
        text: "您尾号7731信用卡12月05日16:03收入（消费返利）1.70澳大利亚元。【工商银行】",
        time: at("16:03"),
      },
    },
    {
      label:
        "换了格式的工行短信（规则认不出，交给 DeepSeek；应该新建、待确认）",
      path: "sms",
      body: {
        text: "【工商银行】您尾号7731的信用卡于12月05日20:15网上支付WOOLWORTHS ONLINE，消费金额45.60澳大利亚元。",
        time: at("20:15"),
      },
    },
    {
      label: "验证码短信（应该不处理）",
      path: "sms",
      body: {
        text: "【建设银行】您的验证码为 382914，请勿泄露。",
        time: at("20:20"),
      },
    },
  ];

async function main() {
  if (token.length < 32)
    console.log(
      "提醒：.env.local 里的 CARD_PILOT_INGEST_TOKEN 没配或短于 32 个字符，接口会回 503\n",
    );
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
      `── ${c.label}\n   ${res.status}  ${String(body.message ?? body.error ?? "")}` +
        `${body.status ? `  （状态：${body.status}）` : ""}  ${Date.now() - started}ms`,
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
