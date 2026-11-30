// 信息不全时也先给方案，不卡住（第 5 步，项目主人："像和成熟的大模型对话一样"）。
// 缺金额、或不知道在门店还是网上买时，不再只是反问，而是给一张"先看看"的方案卡：
//   - 门店付、网上付分别推荐哪张卡，实际返现比例多少，大约多少钱以内都按这个比例返（上限够用到哪）；
//   - 下单前清单；
//   - 最后请用户补充金额和渠道，补充后算具体能省多少。
// 比例和"多少钱以内"都由代码用一笔参考金额算出来，不让模型编。

import { convert, type FxTable } from "../fx";
import {
  currencyName,
  formatMoney,
  minorPerMajor,
  type Currency,
  type Money,
} from "../money";
import { recommend, type Library } from "../recommend/engine";
import type {
  CardOption,
  MerchantCategory,
  SpendQuery,
  UserState,
} from "../recommend/types";
import type { BigPurchaseAnswer } from "../types";

// 参考金额：没说金额时，用 100 个单位（如 A$100）算出每张卡的实际返现比例；金额更大时上限会起作用，单独说明
const REFERENCE = 100;
const TOP = 3; // 每种付法最多列 3 张卡

export interface OpenPlanInput {
  amount: Money | null; // 用户说了金额就按实际金额算；没说就按每 100 元估比例
  currency: Currency;
  merchant?: string;
  category?: MerchantCategory;
  region: string;
  channel: "线下" | "线上" | null; // null：两种都列
  applePayAccepted: boolean | null;
  date: string;
  // 购物咨询，下面接着联网比价（第 6b 步）：方案卡只列每种付法的首选，比价卡才是主角；
  // 也不再请用户自己报价格。试用时方案卡列了 6 张卡，把比价结果挤到了两屏之后
  agent?: boolean;
}

// 上限够用到多少钱：这笔参考金额 + 剩下的额度还能"装下"多少消费（取最紧的那个活动）
function coverage(
  option: CardOption,
  reference: Money,
  library: Library,
  fx: FxTable,
): Money | null {
  let limit: number | null = null;
  for (const line of option.rewards) {
    if (!line.capRemaining) continue;
    const campaign = library.campaigns.find((c) => c.id === line.campaignId);
    if (!campaign || campaign.reward.type !== "比例") continue;
    const room =
      convert(line.capRemaining, reference.currency, fx).amount /
      campaign.reward.rate;
    const total = reference.amount + room;
    limit = limit === null ? total : Math.min(limit, total);
  }
  return limit === null
    ? null
    : { amount: Math.floor(limit), currency: reference.currency };
}

function channelLines(
  input: OpenPlanInput,
  channel: "线下" | "线上",
  user: UserState,
  library: Library,
  fx: FxTable,
): { title: string; detail: string }[] {
  const reference: Money = input.amount ?? {
    amount: REFERENCE * minorPerMajor(input.currency),
    currency: input.currency,
  };
  const query: SpendQuery = {
    amount: reference,
    merchant: input.merchant,
    category: input.category,
    region: input.region,
    channel,
    applePayAccepted: input.applePayAccepted ?? channel === "线下",
    date: input.date,
  };
  const rec = recommend(query, user, library, fx);
  const spendCny = convert(reference, "CNY", fx).amount;
  const cardName = (id: string) =>
    library.cards.find((c) => c.id === id)?.name ?? id;
  const label = channel === "线下" ? "门店付" : "网上付";

  return rec.options
    .filter((option) => option.saving.amount > 0)
    .slice(0, input.agent ? 1 : TOP)
    .map((option, index) => {
      const rate = ((option.saving.amount / spendCny) * 100).toFixed(1);
      const limit = coverage(option, reference, library, fx);
      const titles = option.rewards.map((line) => line.title).join(" + ");
      const parts = [
        input.amount
          ? `预计省 ${formatMoney(option.saving)}（${titles}，实际约返 ${rate}%）`
          : `${titles}，实际约返 ${rate}%`,
        limit
          ? `约 ${formatMoney(limit)} 以内都按这个比例返，再多就到上限了`
          : "不设上限",
      ];
      return {
        title: `${label}${index === 0 ? "首选" : `第 ${index + 1} 选择`}：${cardName(option.cardId)}，${option.method}`,
        detail: parts.join("；"),
      };
    });
}

export function buildOpenPlan(
  input: OpenPlanInput,
  missing: string[],
  user: UserState,
  library: Library,
  fx: FxTable,
): BigPurchaseAnswer {
  const channels: ("线下" | "线上")[] = input.channel
    ? [input.channel]
    : ["线下", "线上"];
  const cardBenefits = channels.flatMap((channel) =>
    channelLines(input, channel, user, library, fx),
  );
  if (cardBenefits.length === 0)
    cardBenefits.push({
      title: "这笔没有能拿的返现活动",
      detail: "刷哪张卡都省不了钱，下面的检查照样值得做",
    });

  const local = currencyName(input.currency);
  const plan = [
    `付款时如果让你选人民币还是${local}结算，选${local}：选人民币通常要多付一笔换汇差价`,
    "看一下有没有刷卡附加费（surcharge），有的话算进成本再决定",
    input.agent
      ? "各家价格我去网上查，查到后按各家价格算到手成本，结果在下面"
      : `告诉我${missing.join("、")}，我帮你算具体能省多少`,
  ];
  return {
    kind: "big_purchase",
    title: input.amount
      ? `这笔 ${formatMoney(input.amount)}：门店、网上分别怎么刷`
      : "先看看：怎么刷最划算",
    subtitle: [
      input.merchant,
      input.category,
      input.amount
        ? "还没定在门店还是网上付"
        : "金额还没定，比例按每 100 元估算",
    ]
      .filter(Boolean)
      .join(" · "),
    cardBenefits,
    externalDeals: [],
    plan,
  };
}
