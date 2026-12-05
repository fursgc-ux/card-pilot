// 自动记账（M4）。运行：npm test
// 用内存存储和固定时间，不碰本机文件、不联网。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { initialSelectedCardIds } from "../../data/mock/cards";
import { cards } from "../cards";
import { fallbackFx } from "../fx";
import { matchCard } from "./card-match";
import { handleApplePay, tokenOk } from "./http";
import { ingestApplePay, type ApplePayInput } from "./ingest";
import { localDateTime, parseAmount } from "./parse";
import { ownerProgressContext } from "./owner";
import { addManual, chooseCard, listForPage } from "./service";
import { MemoryTransactionStore } from "./store";

const userCards = cards.filter((c) => initialSelectedCardIds.includes(c.id));
const TOKEN = "t".repeat(40);
const ctx = ownerProgressContext("2026-12-05", fallbackFx);

function deps(store = new MemoryTransactionStore()) {
  let n = 0;
  return {
    store,
    userId: "owner",
    userCards,
    fx: fallbackFx,
    now: new Date("2026-12-05T08:52:00Z"),
    newId: () => `tx-${++n}`,
  };
}

const coles: ApplePayInput = {
  card: "建设银行 畅享留学白金卡",
  merchant: "Coles",
  amount: "A$58.00",
  time: "2026-12-05T19:52:10+11:00",
};

describe("金额和时间", () => {
  test("钱包的几种写法都认：A$、AUD、只写 $（按澳元）、千分位、逗号小数", () => {
    assert.deepEqual(parseAmount("A$58.00"), { amount: 5800, currency: "AUD" });
    assert.deepEqual(parseAmount("58.00 AUD"), {
      amount: 5800,
      currency: "AUD",
    });
    assert.deepEqual(parseAmount("$1,299.50"), {
      amount: 129950,
      currency: "AUD",
    });
    assert.deepEqual(parseAmount("NZ$60"), { amount: 6000, currency: "NZD" });
    assert.deepEqual(parseAmount("JP¥1,000"), {
      amount: 1000,
      currency: "JPY",
    });
    assert.deepEqual(parseAmount("58,00", "EUR"), {
      amount: 5800,
      currency: "EUR",
    });
    assert.deepEqual(parseAmount("-A$12.00"), {
      amount: 1200,
      currency: "AUD",
    });
  });

  test('认不出币种的不猜：只写数字的字符串、只写"¥"（日元还是人民币说不清）', () => {
    assert.equal(parseAmount("58"), null);
    assert.equal(parseAmount("¥1000"), null);
    assert.equal(parseAmount(""), null);
  });

  test("时间取手机本地的日期：带时区的照原样取；没带时区按墨尔本时间", () => {
    assert.deepEqual(localDateTime("2026-12-05T23:59:30+11:00"), {
      date: "2026-12-05",
      time: "23:59",
    });
    assert.deepEqual(localDateTime("2026-12-05T13:10:00Z"), {
      date: "2026-12-06",
      time: "00:10",
    });
  });
});

describe("卡名对应", () => {
  test("按银行认：用户每家银行只有一张卡，中文、英文、简称都认", () => {
    assert.equal(
      matchCard("中国建设银行 龙卡信用卡", userCards),
      "ccb-study-visa-platinum",
    );
    assert.equal(
      matchCard("ICBC Visa Gold", userCards),
      "icbc-travel-visa-gold",
    );
    assert.equal(
      matchCard("Bank of China 5520", userCards),
      "boc-zhuojun-visa-aud",
    );
    assert.equal(matchCard("中行卓隽", userCards), "boc-zhuojun-visa-aud");
  });

  test("认不出就交回空：不猜", () => {
    assert.equal(matchCard("Visa Debit", userCards), null);
  });

  test("用户以前选过的卡名，直接用", () => {
    assert.equal(
      matchCard("My Visa", userCards, { myvisa: "icbc-travel-visa-gold" }),
      "icbc-travel-visa-gold",
    );
  });
});

describe("Apple Pay 记账", () => {
  test("记成待确认，认出卡，给快捷指令一句话", async () => {
    const d = deps();
    const result = await ingestApplePay(coles, d);
    assert.ok(result.ok);
    assert.equal(result.duplicate, false);
    assert.equal(result.transaction.cardId, "ccb-study-visa-platinum");
    assert.equal(result.transaction.status, "pending");
    assert.equal(result.transaction.localDate, "2026-12-05");
    assert.equal(result.transaction.kind, "purchase");
    assert.match(
      result.message,
      /已记下：Coles A\$58\.00（建行畅享留学白金卡），等银行短信确认/,
    );
    assert.equal(d.store.transactions.length, 1);
  });

  test("幂等：同一笔两分钟内发了两次，只记一次", async () => {
    const d = deps();
    await ingestApplePay(coles, d);
    const again = await ingestApplePay(
      { ...coles, time: "2026-12-05T19:53:40+11:00" },
      d,
    );
    assert.ok(again.ok && again.duplicate);
    assert.equal(d.store.transactions.length, 1);
    // 隔了半小时又在 Coles 刷了同样金额：是新的一笔
    await ingestApplePay({ ...coles, time: "2026-12-05T20:25:00+11:00" }, d);
    assert.equal(d.store.transactions.length, 2);
  });

  test("认不出卡也照记，卡空着，提醒用户去交易页选", async () => {
    const d = deps();
    const result = await ingestApplePay({ ...coles, card: "Visa Debit" }, d);
    assert.ok(result.ok);
    assert.equal(result.transaction.cardId, null);
    assert.match(result.message, /没认出是哪张卡/);
  });

  test("负数金额记成退款", async () => {
    const result = await ingestApplePay(
      { ...coles, amount: "-A$12.00" },
      deps(),
    );
    assert.ok(result.ok);
    assert.equal(result.transaction.kind, "refund");
    assert.match(result.message, /一笔退款/);
  });

  test("红线：商户或卡名里像卡号的，整笔不收", async () => {
    const d = deps();
    const result = await ingestApplePay(
      { ...coles, card: "4123 4567 8901 2345" },
      d,
    );
    assert.equal(result.ok, false);
    assert.equal(d.store.transactions.length, 0);
  });

  test("缺字段、金额认不出：不记，说清楚缺什么", async () => {
    assert.equal(
      (await ingestApplePay({ ...coles, merchant: "" }, deps())).ok,
      false,
    );
    const bad = await ingestApplePay({ ...coles, amount: "58" }, deps());
    assert.ok(!bad.ok && /金额认不出/.test(bad.error));
  });
});

describe("接口外壳", () => {
  const request = (body: unknown, token = TOKEN) =>
    new Request("http://localhost/api/ingest/apple-pay", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  test("口令对：记下，201", async () => {
    const d = deps();
    const res = await handleApplePay(request(coles), { ...d, token: TOKEN });
    assert.equal(res.status, 201);
    const body = (await res.json()) as { ok: boolean; message: string };
    assert.ok(body.ok);
    assert.equal(d.store.transactions.length, 1);
  });

  test("口令不对 401；没配口令或口令太短 503：都不记", async () => {
    const d = deps();
    assert.equal(
      (await handleApplePay(request(coles, "wrong"), { ...d, token: TOKEN }))
        .status,
      401,
    );
    assert.equal(
      (await handleApplePay(request(coles), { ...d, token: undefined })).status,
      503,
    );
    assert.equal(
      (await handleApplePay(request(coles, "short"), { ...d, token: "short" }))
        .status,
      503,
    );
    assert.equal(d.store.transactions.length, 0);
  });

  test("线上还没接数据库时不开放；请求不是 JSON 时 400", async () => {
    const d = deps();
    assert.equal(
      (
        await handleApplePay(request(coles), {
          ...d,
          store: null,
          token: TOKEN,
        })
      ).status,
      503,
    );
    assert.equal(
      (await handleApplePay(request("not json"), { ...d, token: TOKEN }))
        .status,
      400,
    );
  });

  test("口令比对：前缀对、长度不同都不算", () => {
    assert.equal(tokenOk(`Bearer ${TOKEN}`, TOKEN), true);
    assert.equal(tokenOk(`Bearer ${TOKEN.slice(0, 10)}`, TOKEN), false);
    assert.equal(tokenOk(null, TOKEN), false);
  });
});

describe("交易页（第 2 小步）", () => {
  test("一条真实记录都没有：给示例并标 demo；有了就只给真实的，新的在前", async () => {
    const store = new MemoryTransactionStore();
    const empty = await listForPage(store, "owner", ctx, new Date());
    assert.equal(empty.demo, true);
    assert.ok(empty.transactions.length > 0);
    assert.ok(empty.progress.length > 0);
    assert.equal((await listForPage(null, "owner", ctx, new Date())).demo, true);

    const d = deps(store);
    await ingestApplePay(coles, d);
    await ingestApplePay(
      { ...coles, merchant: "Lune", time: "2026-12-05T21:00:00+11:00" },
      d,
    );
    const real = await listForPage(store, "owner", ctx, new Date());
    assert.equal(real.demo, false);
    assert.equal(real.progressToday, "2026-12-05");
    assert.deepEqual(
      real.transactions.map((t) => t.merchant),
      ["Lune", "Coles"],
    );
    // 返现从第 4 小步起由规则引擎算：Coles 是超市，建行 5% + 1%
    assert.match(real.transactions[1].cashbackNote, /^预计返 ¥/);
  });

  test("选卡：这一笔和同一个钱包卡名的其他笔一起填上，记住卡名，下次自动认", async () => {
    const store = new MemoryTransactionStore();
    const d = deps(store);
    const unknown = { ...coles, card: "My Visa" };
    const first = await ingestApplePay(unknown, d);
    await ingestApplePay(
      { ...unknown, merchant: "Aldi", time: "2026-12-05T21:00:00+11:00" },
      d,
    );
    assert.ok(first.ok);
    const result = await chooseCard(
      store,
      "owner",
      first.transaction.id,
      "icbc-travel-visa-gold",
      userCards,
      new Date(),
    );
    assert.deepEqual(result, { ok: true });
    assert.ok(
      store.transactions.every((t) => t.cardId === "icbc-travel-visa-gold"),
    );
    assert.match(store.transactions[0].history.at(-1)!.what, /用户选了卡/);
    const later = await ingestApplePay(
      { ...unknown, merchant: "Kmart", time: "2026-12-06T10:00:00+11:00" },
      d,
    );
    assert.ok(later.ok);
    assert.equal(later.transaction.cardId, "icbc-travel-visa-gold");
  });

  test("选卡只能选自己的卡", async () => {
    const store = new MemoryTransactionStore();
    const first = await ingestApplePay(
      { ...coles, card: "My Visa" },
      deps(store),
    );
    assert.ok(first.ok);
    const result = await chooseCard(
      store,
      "owner",
      first.transaction.id,
      "cmb-allcurrency-visa",
      userCards,
      new Date(),
    );
    assert.equal(result.ok, false);
  });

  test("手动补录：存下来、直接算已确认；商户里有卡号、金额不对、不是自己的卡都不存", async () => {
    const store = new MemoryTransactionStore();
    const add = (input: Record<string, unknown>) =>
      addManual(
        store,
        "owner",
        input,
        userCards,
        "2026-12-05",
        new Date(),
        () => "m1",
      );
    const ok = await add({
      merchant: "Aldi",
      amount: 40.5,
      cardId: "ccb-study-visa-platinum",
    });
    assert.deepEqual(ok, { ok: true });
    assert.equal(store.transactions[0].status, "confirmed");
    assert.equal(store.transactions[0].source, "manual");
    assert.deepEqual(store.transactions[0].amount, {
      amount: 4050,
      currency: "AUD",
    });
    assert.equal(store.transactions[0].localDate, "2026-12-05");

    assert.equal(
      (
        await add({
          merchant: "4123 4567 8901 2345",
          amount: 1,
          cardId: "ccb-study-visa-platinum",
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await add({
          merchant: "Aldi",
          amount: 0,
          cardId: "ccb-study-visa-platinum",
        })
      ).ok,
      false,
    );
    assert.equal(
      (
        await add({
          merchant: "Aldi",
          amount: 5,
          cardId: "cmb-allcurrency-visa",
        })
      ).ok,
      false,
    );
    assert.equal(store.transactions.length, 1);
  });
});
