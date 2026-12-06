// 网址版 MCP 的外壳（2026-12-06）：别的 AI 助手（Claude 网页版的自定义连接器、Claude Code 等）通过网址调 Card Pilot 的工具。
// 工具和本机版（stdio）是同一份（lib/mcp/server.ts），这里只管"谁在调、给哪份数据"和 HTTP 这一层。
//
// 项目主人定：带口令看真实数据，不带看示例。
// - 请求头里没有 Authorization：示例用户（演示数据），谁都能连，比如想试用的人自己在 Claude 里加上试；
// - 有 Authorization、而且是对的 MCP 口令（CARD_PILOT_MCP_TOKEN）：项目主人自己，已用额度从线上交易记录算；
// - 有 Authorization 但不对（或者线上没配 MCP 口令）：直接拒绝，不退回示例数据，免得调用方以为自己看的是真实数据。
// MCP 口令和记账口令分开：这里只读，记账口令能写，哪个泄露了只换哪个。
//
// 无状态：每个请求新建一个服务和连接（Vercel 的函数之间不共享内存），回复用普通 JSON，不开长连接。

import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { tokenOk } from "../transactions/http";
import {
  createCardPilotServer,
  demoBase,
  ownerBase,
  type McpBase,
  type McpMode,
} from "./server";

const MIN_TOKEN = 32;
const MAX_BODY = 64_000; // 一次工具调用几百字节；连接时客户端会报一串自己的能力，留够余量

export interface McpHttpDeps {
  token: string | undefined; // CARD_PILOT_MCP_TOKEN
  loadDemo?: () => Promise<McpBase>; // 测试时换成固定日期、备用汇率
  loadOwner?: () => Promise<McpBase>;
}

const denied = (error: string) =>
  Response.json(
    { jsonrpc: "2.0", error: { code: -32001, message: error }, id: null },
    { status: 401, headers: { "WWW-Authenticate": "Bearer" } },
  );

// 看请求头决定给哪份数据；不该给的直接交回拒绝的回复
export function modeOf(
  request: Request,
  token: string | undefined,
): McpMode | Response {
  const header = request.headers.get("authorization");
  if (header === null) return "demo";
  if (!token || token.length < MIN_TOKEN)
    return denied(
      "这个网址没开放真实数据：去掉 Authorization 请求头，可以用示例数据",
    );
  if (!tokenOk(header, token)) return denied("MCP 口令不对");
  return "owner";
}

export async function handleMcp(
  request: Request,
  deps: McpHttpDeps,
): Promise<Response> {
  const mode = modeOf(request, deps.token);
  if (mode instanceof Response) {
    console.info("[mcp] denied");
    return mode;
  }
  const load =
    mode === "owner"
      ? (deps.loadOwner ?? ownerBase)
      : (deps.loadDemo ?? demoBase);
  const server = createCardPilotServer(load, mode);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // 无状态
    enableJsonResponse: true,
    maxRequestBodySize: MAX_BODY,
  });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    // 日志只记用的哪份数据和状态码，不记工具参数（商户、金额、用户原话）
    console.info(`[mcp] ${mode} ${response.status}`);
    return response;
  } finally {
    await server.close();
  }
}
