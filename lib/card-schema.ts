// 卡库的数据规则。data/cards/ 下的 JSON 每次读取前都要先过这一关。
// 用 zod 写：同一份规则既在运行时检查数据填得对不对，也告诉 TypeScript 数据长什么样，
// 不用"类型写一遍、检查再写一遍"。字段的中文说明见 data/cards/README.md。

import { z } from "zod";
import { CURRENCIES } from "./money";

// ---------- 基础零件 ----------

const isoDate = z.iso.date({ error: "日期要写成 2026-11-30 这样的格式" });

const currencySchema = z.enum(CURRENCIES);

// 金额：最小货币单位的整数 + 币种，如 5800 + AUD 表示 58.00 澳元
const moneySchema = z.object({
  amount: z
    .number()
    .int({ error: "金额要用最小单位的整数，如 58.00 澳元写 5800" })
    .nonnegative({ error: "金额不能是负数" }),
  currency: currencySchema,
});

// 比例写成小数：2% 写 0.02。上限 0.2 用来拦住把 2% 误写成 2 的情况
const rateSchema = z
  .number()
  .min(0, { error: "比例不能是负数" })
  .max(0.2, { error: "比例写成小数，2% 写 0.02" });

// 来源：每张卡、每条活动都必须有，过期和可信度都靠它判断
// 银行 App 里的活动页没有网址，就写 App 内路径，原始截图放 data/private/card-sources/
const sourceSchema = z
  .object({
    url: z.url({ error: "来源要写完整的网址" }).optional(),
    appPath: z.string().min(1).optional(), // 如"中国建设银行 App → 信用卡 → 最新优惠 → 更多"
    type: z.enum(["官方", "社区"], { error: "来源类型只能是“官方”或“社区”" }),
    verifiedAt: isoDate, // 最近一次人工核实的日期
  })
  .refine((s) => s.url !== undefined || s.appPath !== undefined, {
    error: "来源要写网址或 App 内路径，至少一个",
  });

// 必填的文字：没写、写成别的类型、写成空字符串，都给同一句中文提示
const requiredText = (message: string) =>
  z.string({ error: message }).min(1, { error: message });

const idSchema = z.string().regex(/^[a-z0-9-]+$/, {
  error: "id 只用小写字母、数字和横线，如 ccb-study",
});

// ---------- 卡 ----------

// 入账方式决定要不要付货币转换费：单一外币卡要写明是哪种外币
const billingSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("人民币入账") }),
  z.object({ mode: z.literal("多币种") }),
  z.object({ mode: z.literal("单一外币"), currency: currencySchema }),
  // 官方没写清楚时填"未确认"，算成本时按可能要付转换费来提醒，不替用户猜
  z.object({ mode: z.literal("未确认") }),
]);

export const cardSchema = z.object({
  id: idSchema,
  bank: requiredText("要写发卡银行"),
  name: requiredText("要写卡片名称"),
  short: requiredText("要写银行简称，如“建行”"),
  network: z.enum(["Visa", "Mastercard"], {
    error: "卡组织只收 Visa 或 Mastercard",
  }),
  billing: billingSchema,
  fxFeeRate: z.union([rateSchema, z.literal("未确认")]), // 货币转换费率，如 1.5% 写 0.015；不清楚填"未确认"
  // 能不能绑 Apple Pay 在境外用。万事达卡 2026 年 4 月才开放，且首批只有部分银行，不能默认都能
  applePay: z.boolean({
    error: "要写这张卡能不能绑 Apple Pay（true 或 false）",
  }),
  source: sourceSchema,
});

// ---------- 活动 ----------

// 活动挂在哪一层。一张卡能参与的活动 = 卡自己的 + 所属银行的 + 卡组织或支付方式的
const scopeSchema = z.discriminatedUnion("level", [
  // 卡活动：只有列出的卡能参加
  z.object({
    level: z.literal("卡"),
    cardIds: z.array(idSchema).min(1, { error: "卡活动至少要写一张卡" }),
  }),
  // 银行活动：这家银行的卡都能参加，条款里排除的卡写进 excludeCardIds
  z.object({
    level: z.literal("银行"),
    bank: requiredText("银行活动要写是哪家银行"),
    excludeCardIds: z.array(idSchema).default([]),
  }),
  // 渠道活动：卡组织（Visa、Mastercard）或支付方式（Apple Pay）办的活动
  z.object({
    level: z.literal("渠道"),
    channel: z.enum(["Visa", "Mastercard", "Apple Pay"], {
      error: "渠道只能是 Visa、Mastercard 或 Apple Pay",
    }),
    excludeCardIds: z.array(idSchema).default([]),
  }),
]);

// 上限可以有好几条，同时生效：如"每月最多 200 元，全年最多 2000 元"
const capSchema = z.object({
  per: z.enum(["笔", "周", "月", "季", "年", "活动期"]),
  amount: moneySchema,
});

// 返多少：按比例，或满足条件后返固定金额
const rewardSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("比例"), rate: rateSchema }),
  z.object({ type: z.literal("固定金额"), amount: moneySchema }),
]);

export const campaignSchema = z
  .object({
    id: idSchema,
    title: requiredText("要写活动名称"),
    scope: scopeSchema,
    kind: z.enum(["笔笔返", "满额返", "超额返", "首笔返"]),
    reward: rewardSchema,
    // 门槛：单笔满多少，或某个周期累计满多少才开始返
    threshold: z
      .object({
        amount: moneySchema,
        basis: z.enum(["单笔", "月累计", "季累计", "活动期累计"]),
      })
      .optional(),
    caps: z.array(capSchema).default([]), // 没有上限就不写
    // 上限按单张卡算，还是同一个人名下的卡合计。有上限时必填
    countBy: z.enum(["卡", "户"]).optional(),
    region: z
      .array(z.string().min(1))
      .min(1, { error: "要写适用地区，如“境外”" }),
    channels: z
      .array(z.enum(["线下", "线上", "Apple Pay"]))
      .min(1, { error: "要写适用的消费方式" }),
    // 商户范围：不限，或限定商户类别（如餐饮、超市）、指定商户（如 Uber Eats）。
    // 指定商户的活动不单独成一层，按谁办的归进卡、银行、渠道三层之一
    merchants: z.object({
      include: z.union([
        z.literal("不限"),
        z
          .object({
            categories: z.array(z.string().min(1)).default([]),
            names: z.array(z.string().min(1)).default([]),
          })
          .refine((m) => m.categories.length + m.names.length > 0, {
            error: "限定商户时，商户类别或指定商户至少写一项",
          }),
      ]),
      exclude: z.array(z.string().min(1)).default([]), // 排除的类别或商户，如"博彩""预付卡充值"
    }),
    // 要不要先报名。条款没写清楚就填"未确认"，推荐时会提醒用户去 App 里看
    needEnroll: z.enum(["需要", "不需要", "未确认"], {
      error: "报名要求只能是“需要”“不需要”或“未确认”",
    }),
    quota: z.string().optional(), // 名额或奖池说明，如"每月前 1 万名"
    startDate: isoDate,
    endDate: isoDate,
    // 不能和哪些活动同一笔一起拿。默认都能叠加，条款写明"不与 XX 同享"的才填活动 id；
    // 条款写明不和任何活动叠加（如中行"不能自行认定同一笔交易可以叠加"）的写 "全部"
    exclusiveWith: z.union([z.literal("全部"), z.array(idSchema)]).default([]),
    source: sourceSchema,
    notes: z.string().optional(), // 条款里其他要提醒用户的事
  })
  // 跨字段检查：结束日期不能早于开始日期（ISO 日期可以直接按字符串比较）
  .refine((c) => c.endDate >= c.startDate, {
    error: "结束日期早于开始日期",
    path: ["endDate"],
  })
  .refine((c) => c.caps.length === 0 || c.countBy !== undefined, {
    error: "有上限时要写上限按“卡”还是按“户”算",
    path: ["countBy"],
  });

// 两个文件整体的规则：id 不能重复
function uniqueIds<T extends { id: string }>(items: T[]) {
  return new Set(items.map((item) => item.id)).size === items.length;
}

export const cardsFileSchema = z
  .array(cardSchema)
  .refine(uniqueIds, { error: "cards.json 里有重复的卡 id" });

export const campaignsFileSchema = z
  .array(campaignSchema)
  .refine(uniqueIds, { error: "campaigns.json 里有重复的活动 id" });

// 从规则直接推出 TypeScript 类型，规则改了类型自动跟着变
export type CardRecord = z.infer<typeof cardSchema>;
export type CampaignRecord = z.infer<typeof campaignSchema>;
export type CampaignLevel = CampaignRecord["scope"]["level"];
