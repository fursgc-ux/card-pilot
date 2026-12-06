// 线上模拟一笔刷卡：npm run try:live（M4 第 7 小步，项目主人定：不在手机上真测，线上模拟一遍，测完删掉）
// 像两个 iOS 快捷指令一样，往线上先发一笔 Apple Pay，再发一条同一笔的中行短信，看能不能记上、配上对。
// 金额故意用 A$1.23，一眼能看出是测试的那笔；短信是 docs/调研-银行短信格式.md 里脱敏过的中行格式（尾号是改过的）。
// 这会真的写进线上的 Supabase，测完按最后打出的 id 删掉（删之前问项目主人）。
// 必须写明发到哪：CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:live
// 口令从 .env.local 的 CARD_PILOT_INGEST_TOKEN 读，脚本不会把它打印出来。

export {}; // 让这个脚本自成一个模块（几个试跑脚本里的变量名不会互相冲突）

const BASE = process.env.CARD_PILOT_BASE_URL;
if (!BASE) {
  console.error(
    "要写明发到哪个网址，比如：CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:live",
  );
  process.exit(1);
}

try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_INGEST_TOKEN ?? "";
if (!token) {
  console.error(".env.local 里没有 CARD_PILOT_INGEST_TOKEN");
  process.exit(1);
}

// 墨尔本此刻的时间，写成快捷指令"格式化日期 · ISO 8601 · 包括时间"的样子：2026-12-06T20:41:05+11:00
function melbourneNow(offsetMinutes = 0) {
  const at = new Date(Date.now() + offsetMinutes * 60_000);
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Melbourne",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "longOffset",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  const offset = get("timeZoneName").replace("GMT", "") || "+00:00";
  return {
    iso: `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}:${get("second")}${offset}`,
    cnDate: `${get("year")}年${get("month")}月${get("day")}日`,
  };
}

const paid = melbourneNow();
const texted = melbourneNow(1); // 银行短信一般晚一会儿到

const CASES: { label: string; path: string; body: Record<string, unknown> }[] =
  [
    {
      label: "Apple Pay：中行卡在 Aldi 付 A$1.23（应该记下、待确认）",
      path: "apple-pay",
      body: {
        card: "中国银行 长城卓隽",
        merchant: "Aldi",
        amount: "A$1.23",
        time: paid.iso,
      },
    },
    {
      label: "中行短信，同一笔（应该对上、改成已确认）",
      path: "sms",
      body: {
        text: `您的信用卡5520VISA Apple Pay于${paid.cnDate}，在ALDI S消费AUD1.23元。【中国银行】`,
        time: texted.iso,
      },
    },
  ];

async function main() {
  const ids = new Set<string>();
  console.log(`发到 ${BASE}\n`);
  for (const c of CASES) {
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
    if (typeof body.id === "string") ids.add(body.id);
    console.log(`● ${c.label}`);
    console.log(`  HTTP ${res.status}`);
    console.log(`  ${JSON.stringify(body)}\n`);
  }
  console.log(
    ids.size
      ? `测完要删的记录 id：${[...ids].join("、")}`
      : "一条都没记上，看上面的回复找原因",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
