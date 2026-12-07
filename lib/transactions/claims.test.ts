// 对话里说"刚刚刷了"的那笔（M4 第 5 小步）。运行：npm test
// 用内存存储、固定时间和备用汇率，不碰本机文件、不联网。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fallbackFx } from "../fx";
import {
  confirmClaim,
  findClaim,
  noteClaim,
  removeClaim,
  unmatchedClaim,
  waitingClaim,
} from "./claims";
import { ingestApplePay } from "./ingest";
import { ingestSms } from "./ingest-sms";
import { ownerCards, ownerProgressContext } from "./owner";
import { paidToday } from "./paid";
import { computeProgress } from "./progress";
import { listForPage } from "./service";
import { MemoryTransactionStore } from "./store";

const userCards = ownerCards();
const ctx = ownerProgressContext("2026-12-05", fallbackFx);
// 墨尔本 2026-12-05 19:55（UTC+11）
const NOW = new Date("2026-12-05T08:55:00Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const A58 = { amount: 5800, currency: "AUD" as const };

function deps(store: MemoryTransactionStore, now = NOW) {
  let n = 0;
  return {
    store,
    userId: "owner",
    userCards,
    fx: fallbackFx,
    now,
    newId: () => `tx-${++n}`,
    readSms: async () => null,
    progress: ownerProgressContext("2026-12-05", fallbackFx),
  };
}

async function claimed() {
  const store = new MemoryTransactionStore();
  assert.equal(
    await noteClaim(
      store,
      "owner",
      { amount: A58, merchant: "Coles" },
      NOW,
      () => "claim-1",
    ),
    "noted",
  );
  return store;
}

describe("替用户记下对话里说的那笔", () => {
  test("记下以后 48 小时内交易页不显示、进度不算；同一天同金额再说一遍不重复记", async () => {
    const store = await claimed();
    const [claim] = await store.list("owner");
    assert.equal(claim.source, "chat");
    assert.equal(claim.cardId, null);
    assert.equal(claim.merchant, "Coles");
    assert.equal(claim.localDate, "2026-12-05");
    assert.equal(waitingClaim(claim, later(47)), true);
    assert.equal(
      await noteClaim(store, "owner", { amount: A58 }, later(1), () => "x"),
      "already",
    );
    assert.equal((await store.list("owner")).length, 1);

    const page = await listForPage(store, "owner", ctx, later(1));
    assert.equal(page.demo, true); // 只有这一笔、还在等：页面照旧给示例
    const r = computeProgress({ ...ctx, transactions: [claim] });
    assert.deepEqual(r.usage, {});
  });

  test("48 小时还没对上：交易页显示待匹配；确认之后按选的卡算进进度", async () => {
    const store = await claimed();
    const page = await listForPage(store, "owner", ctx, later(49));
    assert.equal(page.demo, false);
    assert.equal(page.transactions[0].unmatched, true);
    assert.match(page.transactions[0].cashbackNote, /选卡确认，记错了就删掉/);
    assert.equal(
      page.progress.find((p) => p.earned.amount > 0),
      undefined,
    );

    const [claim] = await store.list("owner");
    assert.equal(unmatchedClaim(claim, later(49)), true);
    assert.deepEqual(
      await confirmClaim(
        store,
        "owner",
        claim.id,
        "ccb-study-visa-platinum",
        userCards,
        later(50),
      ),
      { ok: true },
    );
    const after = await listForPage(store, "owner", ctx, later(50));
    assert.equal(after.transactions[0].unmatched, undefined);
    assert.equal(after.transactions[0].status, "confirmed");
    assert.match(after.transactions[0].cashbackNote, /^预计返 ¥/);
    // 确认过的不能再删
    assert.equal((await removeClaim(store, "owner", claim.id)).ok, false);
  });

  test("记错了：删掉；自动记的交易删不了", async () => {
    const store = await claimed();
    const [claim] = await store.list("owner");
    assert.deepEqual(await removeClaim(store, "owner", claim.id), {
      ok: true,
    });
    assert.equal((await store.list("owner")).length, 0);

    await ingestApplePay(
      {
        card: "建设银行 畅享留学白金卡",
        merchant: "Coles",
        amount: "A$12.00",
        time: "2026-12-05T19:00:00+11:00",
      },
      deps(store),
    );
    const [auto] = await store.list("owner");
    assert.equal((await removeClaim(store, "owner", auto.id)).ok, false);
  });
});

describe("和 Apple Pay、银行短信对上", () => {
  test("Apple Pay 来了：合成一笔，卡和商户用 Apple Pay 的；再来短信就确认；Apple Pay 重发不多记", async () => {
    const store = await claimed();
    const d = deps(store, later(2));
    const ap = await ingestApplePay(
      {
        card: "建设银行 畅享留学白金卡",
        merchant: "Coles Southbank",
        amount: "A$58.00",
        time: "2026-12-05T21:40:00+11:00",
      },
      d,
    );
    assert.ok(ap.ok);
    assert.match(ap.message, /和你在对话里说的那笔（A\$58\.00）对上了/);
    let [t] = await store.list("owner");
    assert.equal((await store.list("owner")).length, 1);
    assert.deepEqual(t.seenBy, ["chat", "apple_pay"]);
    assert.equal(t.cardId, "ccb-study-visa-platinum");
    assert.equal(t.merchant, "Coles Southbank");
    assert.equal(t.status, "pending");

    // 快捷指令重发同一笔：算重复（合成后的这笔来源是"对话"，也要认得出）
    const again = await ingestApplePay(
      {
        card: "建设银行 畅享留学白金卡",
        merchant: "Coles Southbank",
        amount: "A$58.00",
        time: "2026-12-05T21:41:00+11:00",
      },
      d,
    );
    assert.ok(again.ok && again.duplicate);

    const sms = await ingestSms(
      {
        text: "【建设银行】您尾号2046的龙卡信用卡12月05日18:41在COLES 0123 SOUTHBANK消费/预付款58.00澳元。",
        time: "2026-12-05T21:42:00+11:00",
      },
      d,
    );
    assert.ok(sms.ok && sms.outcome === "matched");
    [t] = await store.list("owner");
    assert.deepEqual(t.seenBy, ["chat", "apple_pay", "sms"]);
    assert.equal(t.status, "confirmed");
  });

  test("只来了短信：直接合成、已确认", async () => {
    const store = await claimed();
    const sms = await ingestSms(
      {
        text: "【建设银行】您尾号2046的龙卡信用卡12月06日08:00在COLES 0123 STH MELBOUR消费/预付款58.00澳元。",
        time: "2026-12-06T11:00:00+11:00",
      },
      deps(store, later(15)),
    );
    assert.ok(sms.ok && sms.outcome === "matched");
    const [t] = await store.list("owner");
    assert.equal((await store.list("owner")).length, 1);
    assert.equal(t.status, "confirmed");
    assert.equal(t.cardId, "ccb-study-visa-platinum");
    assert.equal(t.merchant, "COLES 0123 STH MELBOUR");
  });

  test("金额不一样、或者隔了两天以上：不对", async () => {
    const store = await claimed();
    const all = await store.list("owner");
    const target = { kind: "purchase" as const, localDate: "2026-12-05" };
    assert.ok(findClaim(all, { ...target, amount: A58 }, fallbackFx));
    assert.equal(
      findClaim(
        all,
        { ...target, amount: { amount: 5900, currency: "AUD" } },
        fallbackFx,
      ),
      null,
    );
    assert.equal(
      findClaim(
        all,
        { ...target, amount: A58, localDate: "2026-12-08" },
        fallbackFx,
      ),
      null,
    );
    assert.equal(
      findClaim(all, { ...target, amount: A58, kind: "refund" }, fallbackFx),
      null,
    );
  });
});

describe("对话里要用的今天的记录", () => {
  test("自动记的那笔带上返现和额度；对话里说的那笔标成还在等", async () => {
    const store = await claimed();
    await ingestApplePay(
      {
        card: "建设银行 畅享留学白金卡",
        merchant: "Coles",
        amount: "A$20.00",
        time: "2026-12-05T19:30:00+11:00",
      },
      deps(store),
    );
    const all = await store.list("owner");
    const result = computeProgress({ ...ctx, transactions: all });
    const today = paidToday(all, result, "2026-12-05", fallbackFx);
    assert.equal(today.length, 2);
    const claim = today.find((r) => r.waiting)!;
    assert.equal(claim.cashback, undefined);
    const auto = today.find((r) => r.auto)!;
    assert.match(auto.cashback!, /^预计返 ¥/);
    assert.ok(
      auto.quota!.some((q) =>
        /^境外餐饮商超笔笔 5% 返现：本月已返 ¥.+，每月上限 ¥100\.00，还剩 ¥/.test(
          q,
        ),
      ),
    );
    assert.deepEqual(paidToday(all, result, "2026-12-06", fallbackFx), []);
  });
});
