// 交易记录（M4 自动记账，PRD F3、F4）。
// 一笔交易从哪来（Apple Pay 快捷指令 / 银行短信 / 手动补录）、现在是什么状态、经历过哪些变化，都记在这一条里。
// 隐私：只存卡在钱包里的名字（可能带尾号），不存卡号；不存位置；验证码短信根本不会进来。

import type { Money } from "../money";
import type { TransactionSource, TransactionStatus } from "../types";

// 来源：Apple Pay 快捷指令 / 银行短信 / 手动补录。
// 状态：待确认（只有一边的记录，比如只有 Apple Pay）→ 已确认（Apple Pay 和短信对上了，或用户自己补录、确认过）→ 已核对（和账单核对过，M5）
export type { TransactionSource, TransactionStatus };
// 退款要从原交易所在活动的已刷金额里扣回（PRD F4，第 4 小步做）
export type TransactionKind = "purchase" | "refund";

export interface TransactionEvent {
  at: string; // 服务器时间，ISO
  what: string; // 发生了什么，一句话（"Apple Pay 快捷指令记入"）
}

export interface Transaction {
  id: string;
  userId: string; // 第一版只有一个用户（项目主人定，2026-12-05），列先留着，M6 加登录不用改表
  cardId: string | null; // 对应卡库里的哪张卡；认不出时为空，等用户在交易页选
  cardLabel: string; // 快捷指令传来的卡名，原样保留，方便以后对照
  merchant: string;
  amount: Money;
  localDate: string; // 手机本地日期（去重按天匹配用，PRD F3）
  localTime: string | null; // 手机本地时间 HH:mm
  kind: TransactionKind;
  source: TransactionSource;
  status: TransactionStatus;
  history: TransactionEvent[]; // 状态什么时候、因为什么变的（出错时能查）
}

export const OWNER_ID = "owner";
