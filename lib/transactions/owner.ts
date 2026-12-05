// 第一版只有一个用户（项目主人定，2026-12-05）：用卡包里的三张卡（和首页一样）。
// M6 加登录后，换成"当前登录用户"和他自己的卡，用到这里的接口都不用改。

import { initialSelectedCardIds } from "../../data/mock/cards";
import { cards } from "../cards";
import { OWNER_ID } from "./types";

export const ownerId = OWNER_ID;

export function ownerCards() {
  return cards.filter((c) => initialSelectedCardIds.includes(c.id));
}
