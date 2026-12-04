// 用户这次是不是购物咨询（问在哪买、哪家便宜、怎么买最划算）。
// 联网比价（B47）和算卡工具的方案卡（购物咨询时不再问金额，B51）都用它。

import type { ToolContext } from "./types";

// 用户有没有问"在哪买、哪家便宜、怎么买最划算"（B47：只问刷哪张卡，模型也去比价，提示词管不住，改成代码校验）。
// 看最新一句；最新一句没说、也不是在问刷哪张卡，就看上一句（"那 Coach 的包呢"是接着上一句的购物咨询）
const SHOPPING =
  /在哪|哪里买|哪儿买|去哪买|哪家|便宜|贵不贵|怎么买|划算吗|比价|价格|什么价|优惠|折扣|打折|促销|教育价|学生价/;
const CARD_QUESTION = /刷哪张|用哪张|哪张卡|刷什么卡|用什么卡|怎么付/;

// 最新一句明确在问去哪买、怎么买、哪家便宜（B54）：这种一定要联网比价，模型没调就由代码要求它调。
// 比上面的 SHOPPING 窄（不含"优惠""价格"这类问活动时也会说的词），而且只看最新一句：
// 点"网上付"这种接着上一句的回答，不会再比一次价。
// "哪里 / 哪家"后面隔几个字接"买、卖、便宜"都算（"哪家卖得便宜""在哪能买到"）；
// "哪张卡"不算；"买单"是结账，不算；隔着逗号的不算（"在哪报名，报了更便宜吗"）
const WHERE_TO_BUY =
  /(?:在哪|去哪|哪里|哪儿|哪家)[^，,。？?！!\s]{0,3}?(?:买(?!单)|卖|便宜)|哪家(?:最|更)?划算|怎么买(?!单)|比价|比比价/;

const asksShopping = (text: string) =>
  SHOPPING.test(text) || WHERE_TO_BUY.test(text);

export function whereToBuyAsked(ctx: ToolContext): boolean {
  return WHERE_TO_BUY.test(ctx.userMessages?.at(-1) ?? ctx.userText);
}

export function shoppingAsked(ctx: ToolContext): boolean {
  const said = ctx.userMessages;
  if (!said?.length) return asksShopping(ctx.userText);
  const latest = said[said.length - 1];
  if (asksShopping(latest)) return true;
  if (CARD_QUESTION.test(latest)) return false;
  const previous = said[said.length - 2];
  return previous ? asksShopping(previous) : false;
}
