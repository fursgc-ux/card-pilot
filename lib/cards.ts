// 卡库读取层：页面要用卡和活动，都从这里拿，不直接读 JSON。
// 读的时候先过 zod 检查，数据不合格就直接报错，不会把错数据带进页面和推荐。

import campaignsJson from "@/data/cards/campaigns.json";
import cardsJson from "@/data/cards/cards.json";
import { campaignsFileSchema, cardsFileSchema } from "./card-schema";
import type { CardRecord } from "./card-schema";

export const cards = cardsFileSchema.parse(cardsJson);
export const campaigns = campaignsFileSchema.parse(campaignsJson);

// 按 id 找卡；找不到返回 undefined
export function cardById(id: string): CardRecord | undefined {
  return cards.find((card) => card.id === id);
}

// 入账方式的简短说法，用在卡名下面
export function billingLabel(card: CardRecord): string {
  const billing = card.billing;
  if (billing.mode === "单一外币") return `单一外币（${billing.currency}）`;
  if (billing.mode === "未确认") return "入账方式待确认";
  return billing.mode;
}

// 交给页面组件的卡：只带显示要用的字段
export interface CardView {
  id: string;
  name: string;
  network: CardRecord["network"];
  billing: string;
}

export function toCardView(card: CardRecord): CardView {
  return { id: card.id, name: card.name, network: card.network, billing: billingLabel(card) };
}
