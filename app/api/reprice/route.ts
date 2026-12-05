// 改价格接口：POST /api/reprice（第 6b 步，选型 2A）。
// 比价卡上"价格不对？改一下"：用户填了实际价格，用固定流程马上重算这一家，不调模型、不联网。
// 请求体 { "quote": { 商户、商品、币种、线上线下… }, "amount": 279 }，返回 { "row": 比价卡的一行 }。

import { apiDenied } from "@/lib/access";
import { toRow } from "@/lib/agent/build";
import { priceQuote } from "@/lib/agent/quote";
import { quoteInput, toPriceQuote } from "@/lib/agent/schema";
import { campaigns, cards } from "@/lib/cards";
import { appToday } from "@/lib/dates";
import { fxFor } from "@/lib/fx-cache";
import { merchantNotes } from "@/lib/merchants";
import { minorPerMajor } from "@/lib/money";
import { ownerUserState } from "@/lib/transactions/owner";

export async function POST(request: Request) {
  const denied = await apiDenied(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as {
    quote?: Record<string, unknown>;
    amount?: unknown;
  } | null;
  const quote = body?.quote;
  // 页面发来的报价是比价卡里存的那一份（金额是最小单位），换回"元"再按统一格式校验
  const currency = quote?.price as { currency?: unknown } | undefined;
  const parsed = quoteInput.safeParse({
    merchant: quote?.merchant,
    product: quote?.product,
    category: quote?.category,
    channel: quote?.channel,
    applePayAccepted: quote?.applePayAccepted,
    currency: currency?.currency,
    amount: body?.amount,
  });
  if (!parsed.success)
    return Response.json({ error: "价格格式不对" }, { status: 400 });
  // 最小单位要是整数：日元没有小数，澳元最多两位
  const minor = parsed.data.amount * minorPerMajor(parsed.data.currency);
  if (Math.abs(minor - Math.round(minor)) > 1e-6)
    return Response.json({ error: "价格小数位太多" }, { status: 400 });

  const date = appToday();
  const library = { cards, campaigns, merchantNotes };
  const fx = await fxFor(date);
  // 已用额度和对话一样从交易记录算（M4 第 4 小步）
  const result = priceQuote(toPriceQuote(parsed.data), {
    user: await ownerUserState(date, fx),
    library,
    fx,
    date,
  });
  return Response.json({
    row: { ...toRow(result, [], library), userPrice: true },
  });
}
