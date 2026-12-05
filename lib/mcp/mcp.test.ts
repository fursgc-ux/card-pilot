// MCP 服务（第 6 步重构第 6 小步）。运行：npm test
// 用 MCP 官方工具包的内存连接，把一个测试用的客户端和服务接在一起，像别的 Agent 那样列工具、调工具。
// 汇率用备用汇率、日期固定，不联网。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import { fallbackFx } from "../fx";
import { merchantNotes } from "../merchants";
import { createCardPilotServer, type McpBase } from "./server";

const base = async (): Promise<McpBase> => ({
  user: {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  },
  library: { cards, campaigns, merchantNotes },
  fx: fallbackFx,
  date: "2026-12-05",
});

async function connect() {
  const server = createCardPilotServer(base);
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

async function call(name: string, args: Record<string, unknown>) {
  const client = await connect();
  const result = await client.callTool({ name, arguments: args });
  await client.close();
  const content = result.content as { type: string; text: string }[];
  return {
    text: content.map((c) => c.text).join("\n"),
    isError: !!result.isError,
  };
}

describe("MCP 服务", () => {
  test("只开放 4 个不调模型的工具，都标了只读；服务带使用说明", async () => {
    const client = await connect();
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [
      "campaign_rules",
      "card_progress",
      "list_cards",
      "recommend_card",
    ]);
    assert.ok(tools.every((t) => t.annotations?.readOnlyHint));
    const recommend = tools.find((t) => t.name === "recommend_card")!;
    assert.ok("userQuestion" in (recommend.inputSchema.properties ?? {}));
    assert.match(client.getInstructions() ?? "", /照原样引用，不要自己算/);
    await client.close();
  });

  test("算卡：结果和 Card Pilot 页面一样由规则引擎算，标明是演示数据", async () => {
    const { text } = await call("recommend_card", {
      merchant: "Coles",
      amount: 58,
      channel: "线下",
      userQuestion: "Coles 58 刀刷哪张",
    });
    assert.match(text, /推荐：畅享留学白金卡，用 Apple Pay 付，预计省 ¥15\.93/);
    assert.match(text, /演示数据/);
    assert.doesNotMatch(text, /没有核对/);
  });

  test("给了用户原话：照样核对，原话里没有的金额当作没说", async () => {
    const { text } = await call("recommend_card", {
      merchant: "Officeworks",
      amount: 600,
      channel: "线下",
      userQuestion: "在 Officeworks 门店刷哪张",
    });
    assert.match(text, /代码校验：金额 600 不在用户说过的话里，当作没说/);
  });

  test("没给用户原话：照调用方的参数算，结果里注明没核对过", async () => {
    const { text } = await call("recommend_card", {
      merchant: "Officeworks",
      amount: 600,
      channel: "线下",
    });
    assert.match(text, /代码校验：调用方没给用户原话/);
    assert.doesNotMatch(text, /不在用户说过的话里/);
    assert.match(text, /推荐：/);
  });

  test("红线照旧：原话里有卡号，不算、不往下传", async () => {
    const { text, isError } = await call("recommend_card", {
      merchant: "Coles",
      amount: 58,
      userQuestion: "我的卡 4123 4567 8901 2345 刷 Coles 58 行吗",
    });
    assert.ok(isError);
    assert.doesNotMatch(text, /4123/);
    assert.match(text, /不需要卡号/);
  });

  test("先查清单拿 id，再查进度", async () => {
    const list = await call("list_cards", {});
    assert.match(list.text, /boc-visa-offline-3pct/);
    const progress = await call("card_progress", {
      campaignIds: ["boc-visa-offline-3pct"],
    });
    assert.match(progress.text, /已返 US\$0\.00，还剩 US\$30\.00/);
  });
});
