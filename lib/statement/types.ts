// 账单截图识别（M5 第 3 小步）：从银行 App 的账单明细截图里读出每一行交易。
// 只读 5 个字段（日期、描述、金额、币种、类型），外加入账币种和原币不同时的原币金额；
// 姓名、卡号、额度、应还款额这些一概不读、不存（PRD F5"只提取日期、商户、金额、返现，其他信息不保存"）。

import type { Money } from "../money";

// 每一行是什么：消费 / 返现 / 退款退货 / 还款 / 其他（年费、手续费、利息这类）
export type StatementRowType =
  "purchase" | "cashback" | "refund" | "repayment" | "other";

export const ROW_TYPES: StatementRowType[] = [
  "purchase",
  "cashback",
  "refund",
  "repayment",
  "other",
];

export interface StatementRow {
  date: string; // YYYY-MM-DD，截图上写的那个日期（消费看交易日，返现只有记账日）
  description: string; // 截图上的描述，原样照抄
  amount: Money; // 入账金额，一律正数；收还是支看 type
  original?: Money; // 入账币种和消费币种不同时，截图上另写的原币金额（比如建行人民币入账卡下面那行小字 AUD 7.40）
  type: StatementRowType;
}

// 模型读一张截图的结果，加上花了多少 token、多久（评测比两家模型用）
export interface StatementReading {
  rows: StatementRow[];
  dropped: number; // 代码检查没通过、扔掉的行数
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

export type StatementImage = { data: Uint8Array; mediaType: string };

export type StatementReader = (
  image: StatementImage,
) => Promise<StatementReading | null>;
