// 网址版 MCP：POST /api/mcp（2026-12-06）。别的 AI 助手把这个网址加成连接器，就能调 Card Pilot 的 4 个只读工具。
// 不带 Authorization 请求头：示例用户的数据；带 "Authorization: Bearer <MCP 口令>"：项目主人的真实记录。
// 详细规则见 lib/mcp/http.ts。网站的访问口令（cookie）管不到这里，proxy.ts 放行，由这里自己把关。
// 只开 POST：无状态、不开长连接，GET、DELETE 由 Next.js 回 405。

import { handleMcp } from "@/lib/mcp/http";

export async function POST(request: Request) {
  return handleMcp(request, { token: process.env.CARD_PILOT_MCP_TOKEN });
}
