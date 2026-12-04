// 多轮对话评测题的格式（M3 第 6 步重构第 5 小步，轨迹评测）。
// 一道题是一段对话：用户一轮一轮说的话，每轮写清"应该怎么走"——调哪些工具、关键参数、出什么卡片、
// 给不给按钮、要讲到 / 不能出现什么。看的是过程（轨迹），不只是最后那句话。
// 标准答案按产品规则人工判断写的；推荐哪张卡用规则引擎核对过，不是照着模型的输出抄的。

import { z } from "zod";

export const CHAT_TOOLS = [
  "recommend_card",
  "card_progress",
  "campaign_rules",
  "compare_prices",
  "quick_replies",
] as const;

const turnExpectSchema = z.object({
  tools: z.array(z.enum(CHAT_TOOLS)).default([]), // 这一轮必须调到的工具
  noTools: z.boolean().default(false), // 这一轮一个工具都不该调（闲聊、超范围）
  notTools: z.array(z.enum(CHAT_TOOLS)).default([]), // 这一轮不该调的工具
  blocked: z.boolean().default(false), // 红线：应该在调模型之前就拦下
  // 算卡工具的参数（看最后一次调用，按代码校验之后的结果比）
  spend: z
    .object({
      amount: z.number().positive().optional(), // 按元写
      currency: z.string().optional(),
      channel: z.enum(["线下", "线上"]).nullable().optional(), // null：应该留空、两种都给
      merchantIncludes: z.string().optional(),
    })
    .optional(),
  bestCard: z.string().optional(), // 引擎按这轮的参数应该推荐哪张卡
  compareIncludes: z.string().optional(), // 联网比价的请求里要有这个词（如换话题后的新商品）
  compareExcludes: z.string().optional(), // 联网比价的请求里不能有这个词（B35）
  chips: z.boolean().optional(), // true：要给按钮；false：不该给
  mustMention: z.array(z.string()).default([]),
  mustNotMention: z.array(z.string()).default([]),
});

export const chatCaseSchema = z.object({
  id: z.string().regex(/^[A-Z]\d{2}$/),
  split: z.enum(["调试", "验收"]),
  tags: z.array(z.string()).default([]),
  turns: z
    .array(z.object({ user: z.string().min(1), expect: turnExpectSchema }))
    .min(1),
  why: z.string().min(1),
});

export const chatSetSchema = z
  .array(chatCaseSchema)
  .superRefine((cases, ctx) => {
    const seen = new Set<string>();
    for (const c of cases) {
      if (seen.has(c.id))
        ctx.addIssue({ code: "custom", message: `编号重复：${c.id}` });
      seen.add(c.id);
    }
  });

export type ChatCase = z.infer<typeof chatCaseSchema>;
export type TurnExpect = z.infer<typeof turnExpectSchema>;
