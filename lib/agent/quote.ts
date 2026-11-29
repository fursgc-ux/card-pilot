// 一家报价怎么算：交给规则引擎算每张卡能省多少，再算到手成本。
// Agent 的 compute_saving 工具，和第 6b 步的"价格不对？改一下"都用这里，数字只由代码算。

import { convert, type FxTable } from "../fx";
import { formatMoney } from "../money";
import { recommend, type Library } from "../recommend/engine";
import type { UserState } from "../recommend/types";
import type { PriceQuote, QuoteResult } from "./types";

export interface QuoteContext {
  user: UserState;
  library: Library;
  fx: FxTable;
  date: string;
}

// 第一版只比澳洲商家；以后要比其他地区再放开
export const REGION = "澳大利亚";

export function priceQuote(quote: PriceQuote, ctx: QuoteContext): QuoteResult {
  const rec = recommend(
    {
      amount: quote.price,
      merchant: quote.merchant,
      category: quote.category,
      region: REGION,
      channel: quote.channel,
      applePayAccepted: quote.applePayAccepted,
      date: ctx.date,
    },
    ctx.user,
    ctx.library,
    ctx.fx,
  );
  const priceCny = convert(quote.price, "CNY", ctx.fx);
  // 省下的钱可能是负数（只有手续费、没有返现），这时到手成本比标价还高，照实算
  const saved = rec.best?.saving.amount ?? 0;
  return {
    quote,
    rec,
    priceCny,
    best: rec.best,
    netCost: { amount: priceCny.amount - saved, currency: "CNY" },
  };
}

export function cardLabel(cardId: string, library: Library): string {
  const card = library.cards.find((c) => c.id === cardId);
  return card ? `${card.short} ${card.name}` : cardId;
}

const ENROLL_TEXT = {
  需要: "要报名，用户已报名",
  不需要: "不用报名",
  未确认: "要不要报名还没确认",
} as const;

// 交回给模型看的结果：只给它照抄用的文字，金额都已格式化好
export function quoteForModel(r: QuoteResult, library: Library) {
  const tip = r.rec.enrollTip;
  return {
    商户: r.quote.merchant,
    商品: r.quote.product,
    标价: formatMoney(r.quote.price),
    标价约合: formatMoney(r.priceCny),
    最省: r.best
      ? `${cardLabel(r.best.cardId, library)}（${r.best.method}），实际省 ${formatMoney(r.best.saving)}`
      : "用户没有能用的卡",
    到手成本: formatMoney(r.netCost),
    // 第 6a 步第三次评测：模型提醒"先在某某 App 报名"，App 名称是它自己加的。
    // 把报名情况交给它，提醒就有依据；卡库里写"未确认"的，只能说"先确认要不要报名"
    // 计入的活动里，"需要报名"的一定是用户已经报了（没报的不会计入）
    最省那张算了哪些活动: (r.best?.rewards ?? []).map(
      (l) => `${l.title}（${ENROLL_TEXT[l.needEnroll]}）`,
    ),
    各张卡: r.rec.options.slice(0, 3).map((o) => ({
      卡: cardLabel(o.cardId, library),
      支付方式: o.method,
      实际省: formatMoney(o.saving),
    })),
    报名提示: tip
      ? `${cardLabel(tip.cardId, library)} 再报名${tip.campaigns.map((c) => `「${c.title}」`).join("")}，这笔能再多省 ${formatMoney(tip.extra)}`
      : null,
  };
}
