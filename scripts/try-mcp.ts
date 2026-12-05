// 试跑 MCP 服务：npm run try:mcp
// 像 Claude 桌面版一样，另起一个进程启动 scripts/mcp-server.ts，再通过 MCP 列出工具、调几次，把结果打出来。
// 接 Claude 之前先用它确认服务本身没问题；不需要任何密钥。

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";

const root = path.resolve(__dirname, "..");

const CALLS: { name: string; arguments: Record<string, unknown> }[] = [
  { name: "list_cards", arguments: {} },
  {
    name: "recommend_card",
    arguments: {
      merchant: "Coles",
      amount: 58,
      userQuestion: "Coles 58 刀刷哪张",
    },
  },
  // 没给用户原话：照参数算，结果里注明没核对过
  { name: "recommend_card", arguments: { merchant: "Kmart", amount: 15 } },
  {
    name: "card_progress",
    arguments: { campaignIds: ["boc-visa-offline-3pct"] },
  },
  // 原话里有卡号：不算
  {
    name: "recommend_card",
    arguments: { userQuestion: "我的卡 4123 4567 8901 2345 刷 Coles 58 行吗" },
  },
];

async function main() {
  const client = new Client({ name: "card-pilot-try", version: "0.1.0" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [
        path.join(root, "node_modules/tsx/dist/cli.mjs"),
        "--tsconfig",
        path.join(root, "tsconfig.json"),
        path.join(root, "scripts/mcp-server.ts"),
      ],
      stderr: "inherit",
    }),
  );

  const { tools } = await client.listTools();
  console.log(
    `工具 ${tools.length} 个：${tools.map((t) => t.name).join("、")}`,
  );
  const instructions = client.getInstructions();
  console.log(`服务说明：${instructions ? "有" : "没有"}\n`);

  for (const call of CALLS) {
    const started = Date.now();
    const result = await client.callTool(call);
    const content = result.content as { type: string; text?: string }[];
    const text = content.map((c) => c.text ?? "").join("\n");
    console.log(
      `── ${call.name} ${JSON.stringify(call.arguments)}（${Date.now() - started}ms${result.isError ? "，拦下" : ""}）`,
    );
    console.log(text.split("\n").slice(0, 12).join("\n"), "\n");
  }
  await client.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
