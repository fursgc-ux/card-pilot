// Mock 版"助手"：用简单的关键词判断意图，返回写死的回答。
// 以后会换成：大模型理解问题 → 规则计算金额 → 大模型生成解释。

import { mockBigPurchaseAnswer, mockDailyAnswer } from "@/data/mock/home";
import type { Answer, Intent } from "./types";

const BIG_PURCHASE_KEYWORDS = ["想买", "打算买", "iPhone", "电脑", "学费", "机票", "酒店"];

export function guessIntent(text: string): Intent {
  return BIG_PURCHASE_KEYWORDS.some((word) => text.includes(word))
    ? "big_purchase"
    : "daily";
}

export function mockReply(text: string): Answer {
  return guessIntent(text) === "big_purchase" ? mockBigPurchaseAnswer : mockDailyAnswer;
}
