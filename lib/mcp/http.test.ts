// 网址版 MCP（2026-12-06）。运行：npm test
// 用 MCP 官方工具包的网址客户端，把请求直接交给 handleMcp（不起服务器），像 Claude 连接器那样连接、调工具。
// 重点测"带口令看真实数据，不带看示例"：口令不对、线上没配口令时，绝不能拿到真实数据，也不退回示例。
// 汇率用备用汇率、日期固定，不联网。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { merchantNotes } from "../merchants";
import type { UserState } from "../recommend/types";
import { handleMcp, type McpHttpDeps } from "./http";
import type { McpBase } from "./server";

const TOKEN = "mcp-test-token-0123456789-abcdefghij"; // 测试用，34 个字符
const URL_ = "https://cp.example/api/mcp";

const baseWith = (usage: UserState["usage"]): McpBase => ({
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage,
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: "2026-12-05",
});

// 真实数据这一份：中行线下 3% 本月已经返了 US$10；记下有没有被读过
function deps(token: string | undefined) {
  const seen = { demo: 0, owner: 0 };
  const d: McpHttpDeps = {
    token,
    loadDemo: async () => {
      seen.demo++;
      return baseWith({});
    },
    loadOwner: async () => {
      seen.owner++;
      return baseWith({
        "boc-visa-offline-3pct": {
          earned: { 月: { amount: 1000, currency: "USD" } },
        },
      });
    },
  };
  return { d, seen };
}

// 像 Next.js 路由一样：只开 POST，别的方法回 405
const fetchVia =
  (d: McpHttpDeps): typeof fetch =>
  async (input, init) => {
    const request = new Request(input, init);
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    return handleMcp(request, d);
  };

async function connect(d: McpHttpDeps, header?: string) {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(URL_), {
      fetch: fetchVia(d),
      requestInit: header ? { headers: { Authorization: header } } : {},
    }),
  );
  return client;
}

async function progressText(client: Client) {
  const result = await client.callTool({
    name: "card_progress",
    arguments: { campaignIds: ["boc-visa-offline-3pct"] },
  });
  return (result.content as { text: string }[]).map((c) => c.text).join("\n");
}

// 直接发一个原始请求调查进度工具，看状态码（客户端遇到 401 会抛错，看不到细节）。
// 无状态：不用先连接，一个请求就能调工具；调工具时才会读数据
const rawPost = (d: McpHttpDeps, header?: string) =>
  handleMcp(
    new Request(URL_, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        ...(header ? { authorization: header } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "card_progress",
          arguments: { campaignIds: ["boc-visa-offline-3pct"] },
        },
      }),
    }),
    d,
  );

describe("网址版 MCP", () => {
  test("不带口令：示例用户，额度按都没用算，结果标明是演示数据", async () => {
    const { d, seen } = deps(TOKEN);
    const client = await connect(d);
    assert.match(client.getInstructions() ?? "", /现在是演示/);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 4);
    const text = await progressText(client);
    await client.close();
    assert.match(text, /已返 US\$0\.00，还剩 US\$30\.00/);
    assert.match(text, /演示数据/);
    assert.equal(seen.owner, 0);
  });

  test("带对了口令：项目主人的真实记录，额度从交易记录算", async () => {
    const { d, seen } = deps(TOKEN);
    const client = await connect(d, `Bearer ${TOKEN}`);
    assert.match(client.getInstructions() ?? "", /项目主人自己的账户/);
    const text = await progressText(client);
    await client.close();
    assert.match(text, /已返 US\$10\.00，还剩 US\$20\.00/);
    assert.match(text, /真实账户/);
    assert.equal(seen.demo, 0);
  });

  test("口令不对：401，真实和示例数据都不读", async () => {
    const { d, seen } = deps(TOKEN);
    for (const header of [`Bearer ${TOKEN}x`, "Bearer ", TOKEN, "Basic abc"]) {
      const res = await rawPost(d, header);
      assert.equal(res.status, 401, header);
      assert.equal(res.headers.get("www-authenticate"), "Bearer");
    }
    assert.deepEqual(seen, { demo: 0, owner: 0 });
    await assert.rejects(connect(d, "Bearer wrong"));
    assert.equal(seen.owner, 0);
  });

  test("线上没配 MCP 口令（或太短）：带了 Authorization 一律拒绝，不带照样给示例", async () => {
    for (const token of [undefined, "", "short-token"]) {
      const { d, seen } = deps(token);
      assert.equal((await rawPost(d, "Bearer anything")).status, 401);
      assert.equal((await rawPost(d, `Bearer ${token ?? ""}`)).status, 401);
      assert.equal(seen.owner, 0);
      const ok = await rawPost(d);
      assert.equal(ok.status, 200);
      assert.match(JSON.stringify(await ok.json()), /演示数据/);
      assert.equal(seen.demo, 1);
    }
  });

  test("请求太大：不处理", async () => {
    const { d, seen } = deps(TOKEN);
    const res = await handleMcp(
      new Request(URL_, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
          params: { pad: "x".repeat(70_000) },
        }),
      }),
      d,
    );
    assert.equal(res.status, 413);
    assert.equal(seen.owner, 0);
  });
});
