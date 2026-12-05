// 第一版只有一个用户（项目主人定，2026-12-05）：用卡包里的三张卡（和首页一样）、卡包里的报名状态。
// M6 加登录后，换成"当前登录用户"和他自己的卡，用到这里的接口都不用改。

import {
  initialEnrolledCampaignIds,
  initialSelectedCardIds,
} from "../../data/mock/cards";
import { campaigns, cards } from "../cards";
import type { FxTable } from "../fx";
import { merchantNotes } from "../merchants";
import type { UserState } from "../recommend/types";
import type { NotePaid, PaidRecord } from "../tools/types";
import { noteClaim } from "./claims";
import { paidToday } from "./paid";
import { localDateTime } from "./parse";
import { computeProgress } from "./progress";
import { usageFor, type ProgressContext } from "./service";
import { defaultStore } from "./store";
import { OWNER_ID } from "./types";

export const ownerId = OWNER_ID;

export function ownerCards() {
  return cards.filter((c) => initialSelectedCardIds.includes(c.id));
}

// 算进度要用的：用户的卡、报了哪些名、卡库、汇率、今天
export function ownerProgressContext(
  today: string,
  fx: FxTable,
): ProgressContext {
  return {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    library: { cards, campaigns, merchantNotes },
    fx,
    today,
  };
}

// 对话、改价格接口用的用户状态：已用额度从真实交易记录算（第 4 小步）；
// 线上还没接数据库、或者一笔记录都没有时，按都没用算
export async function ownerUserState(
  today: string,
  fx: FxTable,
): Promise<UserState> {
  return {
    cardIds: initialSelectedCardIds,
    enrolledCampaignIds: initialEnrolledCampaignIds,
    usage: await usageFor(
      defaultStore(),
      ownerId,
      ownerProgressContext(today, fx),
    ),
  };
}

// 对话接口用的：用户状态（已用额度）、今天的记录（"刚刚刷了 58"对不对得上）、替用户记下对话里说的那笔（第 5 小步）。
// 线上还没接数据库时，三样都是空的：额度按都没用算，"刚刚刷了"照旧当成付款前在问
export async function ownerChatState(
  date: string,
  fx: FxTable,
  now: Date,
): Promise<{
  user: UserState;
  paidToday: PaidRecord[];
  notePaid?: NotePaid;
}> {
  const store = defaultStore();
  const ctx = ownerProgressContext(date, fx);
  const user: UserState = {
    cardIds: ctx.cardIds,
    enrolledCampaignIds: ctx.enrolledCampaignIds,
    usage: {},
  };
  if (!store) return { user, paidToday: [] };
  const all = await store.list(ownerId);
  const result = computeProgress({ ...ctx, transactions: all });
  return {
    user: { ...user, usage: result.usage },
    paidToday: paidToday(all, result, localDateTime(undefined, now).date, fx),
    notePaid: (claim) =>
      noteClaim(store, ownerId, claim, now, () => crypto.randomUUID()),
  };
}
