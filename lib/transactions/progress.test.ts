// 进度联动（M4 第 4 小步）：每笔返多少、活动用了多少额度，都从交易记录算。运行：npm test
// 用真实卡库、备用汇率、内存存储，不联网、不调模型（猜类别用假的）。

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { fallbackFx } from "../fx";
import { formatMoney } from "../money";
import { buildCatalog, progressFacts } from "../qa/facts";
import { fillCategory, type CategoryGuesser } from "./category";
import { handleApplePay } from "./http";
import { ownerCards, ownerProgressContext } from "./owner";
import { computeProgress } from "./progress";
import { MemoryTransactionStore } from "./store";
import type { Transaction } from "./types";

const TODAY = "2026-12-05";
const ctx = ownerProgressContext(TODAY, fallbackFx);
const CCB = "ccb-study-visa-platinum";
const BOC = "boc-zhuojun-visa-aud";

let n = 0;
function tx(p: Partial<Transaction> = {}): Transaction {
  n += 1;
  return {
    id: `t${n}`,
    userId: "owner",
    cardId: CCB,
    cardLabel: "建设银行 畅享留学白金卡",
    merchant: "Coles",
    amount: { amount: 200000, currency: "AUD" }, // A$2,000：建行 5% 和 1% 都会被每笔上限截住，结果是整数
    localDate: TODAY,
    localTime: "10:00",
    kind: "purchase",
    source: "apple_pay",
    seenBy: ["apple_pay"],
    status: "confirmed",
    history: [
      {
        at: `2026-12-05T00:00:${String(n % 60).padStart(2, "0")}Z`,
        what: "测试",
      },
    ],
    ...p,
  };
}

const run = (transactions: Transaction[], over = {}) =>
  computeProgress({ ...ctx, ...over, transactions });
const item = (r: ReturnType<typeof run>, id: string) =>
  r.progress.find((p) => p.id === id);

describe("按顺序算每笔返现和额度", () => {
  test("建行超市：5% 每笔最多 ¥50、每月最多 ¥100；第三笔 5% 封顶了，只剩 1%", () => {
    const a = tx({ localTime: "09:00" });
    const b = tx({ localTime: "10:00" });
    const c = tx({ localTime: "11:00" });
    const r = run([c, a, b]); // 顺序打乱也按时间算
    assert.equal(r.perTxn[a.id].note, "预计返 ¥70.00");
    assert.equal(r.perTxn[b.id].note, "预计返 ¥70.00");
    assert.equal(r.perTxn[c.id].note, "预计返 ¥20.00");
    const dining = item(r, "ccb-study-dining-5pct")!;
    assert.equal(formatMoney(dining.earned), "¥100.00");
    assert.equal(dining.capLabel, "每月上限");
    assert.equal(dining.periodLabel, "本月");
    assert.equal(formatMoney(dining.spent), "A$6,000.00");
    // 规则引擎拿到的已用额度：本月 5% 用完了
    assert.equal(
      r.usage["ccb-study-dining-5pct"].earned?.["月"]?.amount,
      10000,
    );
  });

  test("上个月的不算进这个月的额度", () => {
    const nov = tx({ localDate: "2026-11-28" });
    const dec = tx();
    const r = run([nov, dec]);
    assert.equal(r.perTxn[dec.id].note, "预计返 ¥70.00");
    assert.equal(
      formatMoney(item(r, "ccb-study-dining-5pct")!.earned),
      "¥50.00",
    );
  });

  test("待确认的也算进已用额度，进度里单独标出来", () => {
    const a = tx({ status: "pending" });
    const b = tx({ localTime: "11:00" });
    const r = run([a, b]);
    const dining = item(r, "ccb-study-dining-5pct")!;
    assert.equal(formatMoney(dining.earned), "¥100.00");
    assert.equal(formatMoney(dining.pending!), "¥50.00");
    assert.equal(
      r.usage["ccb-study-dining-5pct"].pendingEarned?.["月"]?.amount,
      5000,
    );
  });

  test("没选卡的先不算，也不占额度", () => {
    const a = tx({ cardId: null });
    const r = run([a]);
    assert.equal(r.perTxn[a.id].note, "选好是哪张卡，才能算返现");
    assert.equal(r.perTxn[a.id].kind, "unknown");
    assert.equal(item(r, "ccb-study-dining-5pct")!.earned.amount, 0);
  });
});

describe("退款扣回", () => {
  test("退一半：按比例扣回那笔的返现和已刷；之后的消费按扣回后的额度算", () => {
    const a = tx({ localTime: "09:00" });
    const b = tx({ localTime: "10:00" });
    const back = tx({
      kind: "refund",
      amount: { amount: 100000, currency: "AUD" },
      localTime: "12:00",
      source: "sms",
      seenBy: ["sms"],
    });
    const c = tx({ localTime: "13:00" });
    const r = run([a, b, back, c]);
    assert.equal(
      r.perTxn[back.id].note,
      "退款，进度里扣回 ¥35.00（2026-12-05 Coles 那笔）",
    );
    // 扣回后 5% 本月还剩 ¥25，第三笔拿到 ¥25 + 1% 的 ¥20
    assert.equal(r.perTxn[c.id].note, "预计返 ¥45.00");
    const dining = item(r, "ccb-study-dining-5pct")!;
    assert.equal(formatMoney(dining.earned), "¥100.00");
    assert.equal(formatMoney(dining.spent), "A$5,000.00");
  });

  test("短信里的商户写法不一样也认得出是同一家（都对应表里的 Woolworths）", () => {
    const a = tx({ merchant: "Woolworths" });
    const back = tx({
      kind: "refund",
      merchant: "WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU",
      amount: { amount: 200000, currency: "AUD" },
      localTime: "12:00",
    });
    const r = run([a, back]);
    assert.match(r.perTxn[back.id].note, /^退款，进度里扣回 ¥70\.00/);
    assert.equal(item(r, "ccb-study-dining-5pct")!.earned.amount, 0);
  });

  test("找不到原来那笔：不扣，提示核对账单时再看", () => {
    const back = tx({
      kind: "refund",
      merchant: "JB Hi-Fi",
      amount: { amount: 5000, currency: "AUD" },
    });
    const r = run([back]);
    assert.equal(
      r.perTxn[back.id].note,
      "退款：没找到原来那笔消费，进度里没扣，核对账单时再看",
    );
  });
});

describe("商户类别和付款方式", () => {
  test("表里没有的店：模型猜了就按猜的算并标出来；说不准的只算不限类别的活动", () => {
    const guessed = tx({
      merchant: "Lune Croissanterie",
      categoryGuess: { merchant: "Lune Croissanterie", category: "餐饮" },
    });
    const unsure = tx({
      merchant: "Lune Croissanterie",
      localTime: "11:00",
      categoryGuess: { merchant: "Lune Croissanterie", category: null },
    });
    const r = run([guessed, unsure]);
    assert.equal(
      r.perTxn[guessed.id].note,
      "预计返 ¥70.00 · 按餐饮算（类别是猜的）",
    );
    assert.equal(
      r.perTxn[unsure.id].note,
      '预计返 ¥20.00；不确定这家店算哪类，"境外餐饮商超笔笔 5% 返现"先没算',
    );
  });

  test("短信里的大写商户名按表认成超市", () => {
    const a = tx({
      merchant: "WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU",
      source: "sms",
      seenBy: ["sms"],
    });
    assert.equal(run([a]).perTxn[a.id].note, "预计返 ¥70.00");
  });

  test("中行：Apple Pay 在店里付算线下 3%；短信写了网上支付的，按网上付，只有 1%", () => {
    const store = tx({
      cardId: BOC,
      merchant: "Aldi",
      amount: { amount: 10000, currency: "AUD" },
    });
    const online = tx({
      cardId: BOC,
      merchant: "Aldi",
      amount: { amount: 10000, currency: "AUD" },
      localTime: "11:00",
      source: "sms",
      seenBy: ["sms"],
      sms: {
        bank: "中国银行",
        tail: "1234",
        preauth: false,
        byModel: false,
        online: true,
      },
    });
    const r = run([store, online]);
    const offline3 = item(r, "boc-visa-offline-3pct")!;
    const every1 = item(r, "boc-zhuojun-1pct")!;
    assert.equal(formatMoney(offline3.earned), "US$2.05"); // A$100 按备用汇率是 US$68.60，3% 向下取到分
    assert.equal(formatMoney(every1.earned), "A$1.00");
  });

  test("没报名：一笔都没返时，说清楚报了能返多少（红色）", () => {
    const a = tx({
      cardId: BOC,
      merchant: "Aldi",
      amount: { amount: 10000, currency: "AUD" },
    });
    const r = run([a], { enrolledCampaignIds: [] });
    assert.equal(r.perTxn[a.id].kind, "missed");
    assert.match(r.perTxn[a.id].note, /^没报名".+"，报了这笔能返 ¥/);
    // 没报名的活动不出现在进度里
    assert.equal(item(r, "boc-visa-offline-3pct"), undefined);
  });
});

describe("对话里查进度", () => {
  test("已返里有待确认的，事实里单独说出来", () => {
    const r = run([tx({ status: "pending" })]);
    const user = {
      cardIds: ctx.cardIds,
      enrolledCampaignIds: ctx.enrolledCampaignIds,
      usage: r.usage,
    };
    const entry = buildCatalog(user, ctx.library, TODAY).campaigns.find(
      (e) => e.campaign.id === "ccb-study-dining-5pct",
    )!;
    const text = progressFacts(entry, user, fallbackFx).join("\n");
    assert.match(
      text,
      /本月最多返 ¥100\.00，已返 ¥50\.00（其中 ¥50\.00 的交易还在等银行短信确认），还剩 ¥50\.00/,
    );
  });
});

describe("补商户类别", () => {
  const calls: string[] = [];
  const guess: CategoryGuesser = async (merchant) => {
    calls.push(merchant);
    return merchant.includes("CAFE") ? "餐饮" : null;
  };

  test("表里有的不调模型；表里没有的猜一次；同一家店下次直接沿用", async () => {
    const store = new MemoryTransactionStore();
    const coles = tx({ merchant: "Coles" });
    const cafe1 = tx({ merchant: "SOME CAFE MELBOURNE AU" });
    const cafe2 = tx({
      merchant: "SOME CAFE MELBOURNE AU",
      localTime: "12:00",
    });
    for (const t of [coles, cafe1, cafe2]) await store.add(t);
    calls.length = 0;

    assert.equal(await fillCategory(store, coles, guess), coles);
    const one = await fillCategory(store, cafe1, guess);
    assert.deepEqual(one.categoryGuess, {
      merchant: "SOME CAFE MELBOURNE AU",
      category: "餐饮",
    });
    const two = await fillCategory(store, cafe2, guess);
    assert.equal(two.categoryGuess?.category, "餐饮");
    assert.deepEqual(calls, ["SOME CAFE MELBOURNE AU"]); // 只调了一次
    assert.match(two.history.at(-1)!.what, /沿用同一家店上次的判断/);
  });

  test("模型没答上（超时、出错）：先不填，下次再试；商户名变了就重新判断", async () => {
    const store = new MemoryTransactionStore();
    const t = tx({ merchant: "MYSTERY PTY LTD" });
    await store.add(t);
    const failed = await fillCategory(store, t, async () => undefined);
    assert.equal(failed.categoryGuess, undefined);

    const guessed = await fillCategory(store, t, guess);
    assert.equal(guessed.categoryGuess?.category, null); // 模型也说不准，记下来，不再反复问
    calls.length = 0;
    await fillCategory(store, guessed, guess);
    assert.deepEqual(calls, []);

    const renamed = await fillCategory(
      store,
      { ...guessed, merchant: "Mystery Cafe" },
      async () => "餐饮",
    );
    assert.equal(renamed.categoryGuess?.merchant, "Mystery Cafe");
  });

  test("Apple Pay 记账接口记好以后顺手补类别", async () => {
    const store = new MemoryTransactionStore();
    const TOKEN = "t".repeat(40);
    const res = await handleApplePay(
      new Request("http://x/api/ingest/apple-pay", {
        method: "POST",
        headers: { authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({
          card: "建设银行 畅享留学白金卡",
          merchant: "Tiny Dumpling CAFE",
          amount: "A$23.50",
          time: "2026-12-05T12:30:00+11:00",
        }),
      }),
      {
        token: TOKEN,
        store,
        userId: "owner",
        userCards: ownerCards(),
        fx: fallbackFx,
        now: new Date("2026-12-05T01:30:30Z"),
        newId: () => "ap-1",
        guessCategory: guess,
      },
    );
    assert.equal(res.status, 201);
    const [saved] = await store.list("owner");
    assert.equal(saved.categoryGuess?.category, "餐饮");
  });
});
