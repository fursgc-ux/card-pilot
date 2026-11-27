// 在命令行里试一笔消费：npm run recommend -- 58 Coles 超市
// 参数依次是：金额、商户名、商户类别（可不填）。
// 可选：--online 线上消费（默认不能用 Apple Pay，能用时再加 --applepay），
//       --no-applepay 线下商户不收 Apple Pay，--date 2026-12-05 指定日期，
//       --currency NZD 消费币种（默认澳元），--region 新西兰 消费地（默认澳大利亚）。
// 例：npm run recommend -- 60 皇后镇餐厅 餐饮 --currency NZD --region 新西兰
// 用户的卡和报名情况取自 data/mock/cards.ts（项目主人的三张卡）。

import { campaigns, cards } from "../lib/cards";
import { merchantNotes } from "../lib/merchants";
import { appToday, melbourneToday } from "../lib/dates";
import { fetchFxRates, rateOf } from "../lib/fx";
import {
  CURRENCIES,
  currencyName,
  formatMoney,
  minorPerMajor,
  type Currency,
} from "../lib/money";

import { recommend } from "../lib/recommend/engine";
import {
  MERCHANT_CATEGORIES,
  type MerchantCategory,
  type RewardLine,
} from "../lib/recommend/types";
import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../data/mock/cards";

try {
  process.loadEnvFile(".env.local"); // 读演示日期 NEXT_PUBLIC_DEMO_TODAY
} catch {}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const dateArg = option("date");
const positional = args.filter(
  (a, i) =>
    !a.startsWith("--") &&
    !["--date", "--currency", "--region"].includes(args[i - 1]),
);

const [amountText = "58", merchant = "Coles", categoryText] = positional;
const amount = Number(amountText);
if (!Number.isFinite(amount) || amount <= 0) {
  console.error("金额要写成数字，如 58 或 12.5");
  process.exit(1);
}
if (
  categoryText &&
  !MERCHANT_CATEGORIES.includes(categoryText as MerchantCategory)
) {
  console.error(`商户类别只能是：${MERCHANT_CATEGORIES.join("、")}`);
  process.exit(1);
}
const category = categoryText as MerchantCategory | undefined;
const currency = (option("currency") ?? "AUD").toUpperCase() as Currency;
if (!CURRENCIES.includes(currency)) {
  console.error(`币种只能是：${CURRENCIES.join("、")}`);
  process.exit(1);
}

const date = dateArg ?? appToday();

async function main() {
  const fx = await fetchFxRates(date, melbourneToday());
  const query = {
    amount: { amount: Math.round(amount * minorPerMajor(currency)), currency },
    merchant,
    category,
    region: option("region") ?? "澳大利亚",
    channel: flag("online") ? ("线上" as const) : ("线下" as const),
    applePayAccepted: flag("online") ? flag("applepay") : !flag("no-applepay"),
    date,
  };
  const state = {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: {},
  };
  const result = recommend(
    query,
    state,
    { cards, campaigns, merchantNotes },
    fx,
  );

  const cardName = (id: string) => {
    const card = cards.find((c) => c.id === id)!;
    return `${card.short} ${card.name}`;
  };
  const lineText = (l: RewardLine) =>
    `${l.title}：${l.status === "计入" ? formatMoney(l.amount) : l.status}（${l.reasons.join("；")}）`;

  console.log(
    `\n${formatMoney(query.amount)} · ${merchant}${category ? `（${category}）` : ""} · ${query.channel} · ${date}`,
  );
  console.log(
    `汇率：${fx.provider} ${fx.date}，1 ${currencyName(currency)} ≈ ¥${rateOf(currency, "CNY", fx).toFixed(currency === "JPY" ? 4 : 2)}，结果为估算\n`,
  );

  result.options.forEach((o, i) => {
    console.log(
      `${i + 1}. ${cardName(o.cardId)} · ${o.method}　实际省 ${formatMoney(o.saving)}`,
    );
    for (const l of o.rewards) console.log(`   ✓ ${lineText(l)}`);
    for (const l of o.others.filter((x) => x.status !== "不适用"))
      console.log(`   · ${lineText(l)}`);
    for (const w of o.warnings) console.log(`   ! ${w}`);
  });

  if (result.enrollTip) {
    const tip = result.enrollTip;
    const option = result.options.find((o) => o.cardId === tip.cardId)!;
    const names = tip.campaigns.map((c) => `「${c.title}」`).join("");
    console.log(
      `\n提示：${cardName(tip.cardId)} 再报名${names}，这笔最多能省 ${formatMoney(option.savingIfEnrolled)}，比现在最好的选择多 ${formatMoney(tip.extra)}`,
    );
  }
  console.log("");
}

main();
