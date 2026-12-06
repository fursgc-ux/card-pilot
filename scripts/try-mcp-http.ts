// 试跑网址版 MCP：npm run try:mcp-http（2026-12-06）
// 像 Claude 的自定义连接器一样，通过网址连上 /api/mcp，分三种情况各调一次，把结果打出来：
// 1. 不带口令：应该是示例用户（演示数据）；
// 2. 带对了 MCP 口令：应该是真实账户，已用额度从交易记录算；
// 3. 带错的口令：应该被拒绝（401）。
// 必须写明连哪：CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:mcp-http
// 口令从 .env.local 的 CARD_PILOT_MCP_TOKEN 读，脚本不会把它打印出来；没配就跳过第 2 种。
// 这里的工具都只读，不会写任何数据。

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const BASE = process.env.CARD_PILOT_BASE_URL;
if (!BASE) {
  console.error(
    "要写明连哪个网址，比如：CARD_PILOT_BASE_URL=https://card-pilot-ten.vercel.app npm run try:mcp-http",
  );
  process.exit(1);
}
try {
  process.loadEnvFile(".env.local");
} catch {}
const token = process.env.CARD_PILOT_MCP_TOKEN ?? "";

const PROGRESS = {
  name: "card_progress",
  arguments: { campaignIds: ["boc-visa-offline-3pct"] },
};

async function run(label: string, header?: string) {
  console.log(`● ${label}`);
  const client = new Client({ name: "card-pilot-try", version: "0.1.0" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${BASE}/api/mcp`), {
        requestInit: header ? { headers: { Authorization: header } } : {},
      }),
    );
    const { tools } = await client.listTools();
    console.log(`  工具：${tools.map((t) => t.name).join("、")}`);
    const instructions = client.getInstructions() ?? "";
    console.log(
      `  说明里写的身份：${instructions.match(/现在是[^\n]*/)?.[0] ?? "（没找到）"}`,
    );
    const result = await client.callTool(PROGRESS);
    const text = (result.content as { text: string }[])
      .map((c) => c.text)
      .join("\n");
    console.log(text.replace(/^/gm, "  "));
  } catch (error) {
    // 401 时客户端会报错；只打错误的第一行，不打请求头
    console.log(`  连不上：${String(error).split("\n")[0]}`);
  } finally {
    await client.close().catch(() => {});
  }
  console.log("");
}

async function main() {
  console.log(`连 ${BASE}/api/mcp\n`);
  await run("不带口令（应该是演示数据）");
  if (token) await run("带 MCP 口令（应该是真实账户）", `Bearer ${token}`);
  else
    console.log(
      "● .env.local 里没有 CARD_PILOT_MCP_TOKEN，跳过真实账户这一种\n",
    );
  await run(
    "带错的口令（应该被拒绝，401）",
    "Bearer wrong-token-for-testing-0000000000",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
