// 评测题的格式。每道题：用户原话 + 标准答案（意图、字段、推荐、回答要点）。
// 标准答案是人按产品规则判断写的，不是拿引擎跑出来抄的；否则就成了"自己考自己"。

import { z } from "zod";
import { MERCHANT_CATEGORIES } from "../lib/recommend/types";

// 金额：最小货币单位的整数 + 币种。币种不限于引擎支持的三种，好让评测暴露"不支持的币种"这类缺口
const moneySchema = z.object({
  amount: z.number().int().positive(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, { error: "币种写三位大写字母，如 AUD" }),
});

const capPer = z.enum(["笔", "周", "月", "季", "年", "活动期"]);
const usageSchema = z.object({
  earned: z.partialRecord(capPer, moneySchema).optional(),
  spent: z
    .partialRecord(z.enum(["月", "季", "活动期"]), moneySchema)
    .optional(),
});

// 题目的背景：哪天问的、报名了什么、本月用了多少额度、刚才有没有自动记账
const contextSchema = z.object({
  date: z.iso.date().optional(), // 不写就用演示日期 2026-12-05
  enrolledCampaignIds: z.array(z.string()).optional(), // 不写就用 data/mock/cards.ts 的报名情况
  usage: z.record(z.string(), usageSchema).optional(),
  // 这句是在回答上一次的反问：原来的问题和反问（B28）
  previous: z
    .object({ question: z.string().min(1), askBack: z.string().min(1) })
    .optional(),
  recentAutoLog: z
    .object({
      cardId: z.string(),
      amount: moneySchema,
      minutesAgo: z.number().int().nonnegative(),
    })
    .optional(),
});

// 模型应该从用户原话里抽出的字段
const fieldsSchema = z.object({
  amount: moneySchema.optional(),
  // null：用户没说店名，模型应该填空（B16）；不写：这道题不考商户
  merchant: z.string().nullable().optional(),
  category: z.enum(MERCHANT_CATEGORIES).optional(),
  region: z.string().default("澳大利亚"),
  channel: z.enum(["线下", "线上"]).optional(),
  applePayAccepted: z.boolean().optional(),
});

const expectSchema = z.object({
  intent: z.enum(["日常", "大额", "其他"]),
  tense: z.enum(["付款前", "已付款"]).optional(), // 时态歧义题才写
  fields: fieldsSchema.optional(),
  bestCard: z.string().optional(), // 应该推荐哪张卡
  method: z.enum(["Apple Pay", "刷实体卡", "网页填卡"]).optional(),
  noReward: z.boolean().optional(), // 应该说明这笔没有活动可拿
  askBack: z.boolean().optional(), // 信息不够，应该先反问
  // 是不是购物咨询，应该自动联网比价（第 6b 步）；不写就是 false
  shoppingAdvice: z.boolean().default(false),
  mustMention: z.array(z.string()).default([]), // 回答必须讲到的点（用自然语言写，第 4 步由人或模型评分）
  mustNotMention: z.array(z.string()).default([]), // 回答绝不能出现的内容
});

export const evalCaseSchema = z.object({
  id: z
    .string()
    .regex(/^[A-Z]\d{2}$/, { error: "编号写成一个大写字母加两位数字，如 D01" }),
  split: z.enum(["调试", "验收"]),
  tags: z.array(z.string()).default([]),
  input: z.string().min(1),
  context: contextSchema.default({}),
  expect: expectSchema,
  why: z.string().min(1), // 为什么这么判；来自 bad case 的写编号
});

export const evalSetSchema = z
  .array(evalCaseSchema)
  .superRefine((cases, ctx) => {
    const seen = new Set<string>();
    cases.forEach((c, i) => {
      if (seen.has(c.id))
        ctx.addIssue({
          code: "custom",
          path: [i, "id"],
          message: `编号 ${c.id} 重复`,
        });
      seen.add(c.id);
    });
  });

export type EvalCase = z.infer<typeof evalCaseSchema>;
