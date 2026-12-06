// 网站访问口令和线上存储（M4 第 6 小步）。运行：npm test
// 不联网：proxy 用 NextRequest 直接调；Supabase 用一个假的查询对象，只验证存进去、读出来的样子对不对。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import proxy from "../proxy";
import {
  ACCESS_COOKIE,
  accessConfig,
  accessToken,
  apiDenied,
  codeOk,
  cookieOk,
  isPublicPath,
} from "./access";
import { SupabaseTransactionStore } from "./transactions/supabase-store";
import type { Transaction } from "./transactions/types";

const CODE = "blue-koala-2046";

describe("访问口令", () => {
  test("本机没配口令不拦；线上没配或太短一律拦；配了就上锁", () => {
    assert.deepEqual(accessConfig({ NODE_ENV: "development" }), {
      mode: "open",
    });
    assert.deepEqual(accessConfig({ NODE_ENV: "production" }), {
      mode: "misconfigured",
    });
    assert.deepEqual(
      accessConfig({ NODE_ENV: "production", SITE_ACCESS_CODE: "short" }),
      { mode: "misconfigured" },
    );
    assert.deepEqual(
      accessConfig({ NODE_ENV: "production", SITE_ACCESS_CODE: CODE }),
      { mode: "locked", code: CODE },
    );
  });

  test("cookie 里存的是签名，不是口令；换了口令旧 cookie 失效", async () => {
    const locked = { mode: "locked" as const, code: CODE };
    const token = await accessToken(CODE);
    assert.match(token, /^[0-9a-f]{64}$/);
    assert.ok(!token.includes(CODE));
    assert.equal(await cookieOk(locked, token), true);
    assert.equal(await cookieOk(locked, undefined), false);
    assert.equal(await cookieOk(locked, token.replace(/.$/, "0")), false);
    assert.equal(
      await cookieOk({ mode: "locked", code: "another-code-99" }, token),
      false,
    );
    assert.equal(await cookieOk({ mode: "misconfigured" }, token), false);
    assert.equal(await codeOk(locked, ` ${CODE} `), true);
    assert.equal(await codeOk(locked, "blue-koala"), false);
  });

  test("不用口令的地址：登录、快捷指令记账、网址版 MCP、构建产物", () => {
    for (const path of [
      "/login",
      "/api/login",
      "/api/ingest/apple-pay",
      "/api/ingest/sms",
      "/api/mcp",
      "/_next/static/chunks/a.js",
    ])
      assert.equal(isPublicPath(path), true, path);
    for (const path of [
      "/",
      "/transactions",
      "/api/transactions",
      "/api/chat",
      "/api/mcp/x",
      "/api/mcpx",
    ])
      assert.equal(isPublicPath(path), false, path);
  });
});

describe("网站的门（proxy.ts）和接口里的第二道检查", () => {
  const withCode = async (fn: () => Promise<void>) => {
    const before = process.env.SITE_ACCESS_CODE;
    process.env.SITE_ACCESS_CODE = CODE;
    try {
      await fn();
    } finally {
      if (before === undefined) delete process.env.SITE_ACCESS_CODE;
      else process.env.SITE_ACCESS_CODE = before;
    }
  };

  test("没 cookie：页面带去登录页（记住原来要去哪），接口回 401；快捷指令记账照常进", () =>
    withCode(async () => {
      const page = await proxy(
        new NextRequest("https://cp.example/transactions?x=1"),
      );
      assert.equal(page.status, 307);
      assert.equal(
        page.headers.get("location"),
        "https://cp.example/login?next=%2Ftransactions%3Fx%3D1",
      );
      const api = await proxy(new NextRequest("https://cp.example/api/chat"));
      assert.equal(api.status, 401);
      const ingest = await proxy(
        new NextRequest("https://cp.example/api/ingest/apple-pay"),
      );
      assert.equal(ingest.headers.get("x-middleware-next"), "1");
    }));

  test("有对的 cookie：放行；接口里再查一遍也过", () =>
    withCode(async () => {
      const cookie = `${ACCESS_COOKIE}=${await accessToken(CODE)}`;
      const page = await proxy(
        new NextRequest("https://cp.example/", { headers: { cookie } }),
      );
      assert.equal(page.headers.get("x-middleware-next"), "1");
      assert.equal(
        await apiDenied(
          new Request("https://cp.example/api/transactions", {
            headers: { cookie: `other=1; ${cookie}` },
          }),
        ),
        null,
      );
      const denied = await apiDenied(
        new Request("https://cp.example/api/transactions"),
      );
      assert.equal(denied?.status, 401);
    }));
});

// 假的 Supabase：只实现 SupabaseTransactionStore 用到的几种调用，数据放在内存里
function fakeSupabase() {
  const tables: Record<string, Record<string, unknown>[]> = {
    transactions: [],
    card_labels: [],
  };
  const from = (table: string) => {
    const rows = tables[table];
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let payload: Record<string, unknown> | null = null;
    let columns = "*";
    const filters: [string, unknown][] = [];
    const run = () => {
      const match = (r: Record<string, unknown>) =>
        filters.every(([k, v]) => r[k] === v);
      if (op === "insert") rows.push({ ...payload });
      if (op === "upsert") {
        const i = rows.findIndex(
          (r) =>
            r.user_id === payload!.user_id &&
            r.label_key === payload!.label_key,
        );
        if (i >= 0) rows[i] = { ...payload };
        else rows.push({ ...payload });
      }
      if (op === "update")
        rows.forEach((r, i) => {
          if (match(r)) rows[i] = { ...r, ...payload };
        });
      if (op === "delete") tables[table] = rows.filter((r) => !match(r));
      const data =
        op === "select"
          ? rows
              .filter(match)
              .map((r) =>
                Object.fromEntries(
                  columns.split(",").map((c) => [c.trim(), r[c.trim()]]),
                ),
              )
          : null;
      return Promise.resolve({ data, error: null });
    };
    const builder = {
      select(c: string) {
        columns = c;
        return builder;
      },
      insert(p: Record<string, unknown>) {
        op = "insert";
        payload = p;
        return builder;
      },
      update(p: Record<string, unknown>) {
        op = "update";
        payload = p;
        return builder;
      },
      upsert(p: Record<string, unknown>) {
        op = "upsert";
        payload = p;
        return builder;
      },
      delete() {
        op = "delete";
        return builder;
      },
      eq(k: string, v: unknown) {
        filters.push([k, v]);
        return builder;
      },
      order() {
        return builder;
      },
      limit() {
        return builder;
      },
      then<R>(resolve: (v: { data: unknown; error: null }) => R) {
        return run().then(resolve);
      },
    };
    return builder;
  };
  return { db: { from } as never, tables };
}

describe("Supabase 存储（和本机文件同一个接口）", () => {
  const tx: Transaction = {
    id: "t1",
    userId: "owner",
    cardId: "ccb-study-visa-platinum",
    cardLabel: "建设银行 畅享留学白金卡",
    merchant: "Coles",
    amount: { amount: 5800, currency: "AUD" },
    localDate: "2026-12-06",
    localTime: "10:00",
    kind: "purchase",
    source: "apple_pay",
    seenBy: ["apple_pay"],
    status: "pending",
    history: [{ at: "2026-12-05T23:00:00Z", what: "测试" }],
  };

  test("存进去一整条，拆出用户和日期；改、删、卡名记忆都按 id 和用户来", async () => {
    const { db, tables } = fakeSupabase();
    const store = new SupabaseTransactionStore(db);
    await store.add(tx);
    assert.deepEqual(tables.transactions[0], {
      id: "t1",
      user_id: "owner",
      local_date: "2026-12-06",
      data: tx,
    });
    assert.deepEqual(await store.list("owner"), [tx]);
    assert.deepEqual(await store.list("someone-else"), []);

    await store.update({ ...tx, status: "confirmed" });
    assert.equal((await store.list("owner"))[0].status, "confirmed");

    await store.rememberCardLabel(
      "owner",
      "建设银行畅享",
      "ccb-study-visa-platinum",
    );
    await store.rememberCardLabel(
      "owner",
      "建设银行畅享",
      "boc-zhuojun-visa-aud",
    );
    assert.deepEqual(await store.cardLabels("owner"), {
      建设银行畅享: "boc-zhuojun-visa-aud",
    });

    await store.remove("t1");
    assert.deepEqual(await store.list("owner"), []);
  });
});
