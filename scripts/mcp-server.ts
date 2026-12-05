// Card Pilot 的 MCP 服务，本机版（stdio）：npm run mcp
// Claude 桌面版按配置文件启动这个程序，通过标准输入输出和它说话；怎么接见 README"在 Claude 里用 Card Pilot"。
// 注意：标准输出是专门用来和 Claude 通信的，这里和它调用的代码都不能往标准输出打印（console.log），
// 要记日志只能写到标准错误（console.error）。
// 不读 .env.local：这里的工具都不调模型，不需要任何密钥。

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createCardPilotServer } from "../lib/mcp/server";

async function main() {
  const server = createCardPilotServer();
  await server.connect(new StdioServerTransport());
  console.error("[card-pilot] MCP 服务已启动（stdio）");
}

main().catch((error) => {
  console.error("[card-pilot] 启动失败：", error);
  process.exit(1);
});
