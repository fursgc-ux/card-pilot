// 交易记录（M4 自动记账，PRD F3、F4）。
// 一笔交易从哪来（Apple Pay 快捷指令 / 银行短信 / 手动补录）、现在是什么状态、经历过哪些变化，都记在这一条里。
// 隐私：只存卡在钱包里的名字（可能带尾号），不存卡号；不存位置；验证码短信根本不会进来。

import type { Money } from "../money";
import type { MerchantCategory } from "../recommend/types";
import type { TransactionSource, TransactionStatus } from "../types";

// 来源：Apple Pay 快捷指令 / 银行短信 / 手动补录。
// 状态：待确认（只有一边的记录，比如只有 Apple Pay）→ 已确认（Apple Pay 和短信对上了，或用户自己补录、确认过）→ 已核对（和账单核对过，M5）
export type { TransactionSource, TransactionStatus };
// 退款要从原交易所在活动的已刷、已返里扣回（PRD F4，第 4 小步，lib/transactions/progress.ts）。
// rebate：返利到账的短信没配上任何一笔消费时，单独记一条（M5 第 2 小步）；不算消费，不进活动进度
export type TransactionKind = "purchase" | "refund" | "rebate";

// 银行返了多少（M5 第 2 小步，PRD F5"短信自动核对"）：工行"消费返利"短信配上了哪笔消费，就记在那笔上。
// 只存金额、到账日期、哪家银行哪个尾号；短信原文照样不存
export interface Rebate {
  amount: Money;
  localDate: string;
  localTime: string | null;
  bank: string;
  tail: string;
}

// 和账单核对过（M5 第 5 小步）：账单上实际返了多少，用户确认的是哪种情况。
// match 和账单一致 / not_yet 返现还没到、下次核对再看 / accept 这笔就是不返（额度满了、资金池用完、报名前刷的）/
// out_of_scope 这家不在活动范围（另外记一条排除，以后推荐不算）/ ignore 返多了或预计外返了，知道了
export interface StatementCheck {
  at: string; // 什么时候确认的（ISO）
  reportId: string; // 哪一次核对
  cashback: Money | null; // 账单上实际返的；没看到是 null
  outcome: "match" | "not_yet" | "accept" | "out_of_scope" | "ignore";
  dropped?: string[]; // 选"这笔不返"时，银行没返的那几个活动（usageKey）：算进度时这笔的这几个活动按 0 算
  why?: string; // 这笔不返的原因，给交易页说明用（"额度满了"）
}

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
  source: TransactionSource; // 最先报这笔的来源
  // 哪些来源报过这笔（第 3 小步）：Apple Pay 和短信对上之后两个都在。老记录没有这一项，按 [source] 算
  seenBy?: TransactionSource[];
  // 银行短信里读到的（第 3 小步）：卡尾号、预授权（金额以最终入账为准）、是不是模型读的（规则认不出时的兜底）、
  // 短信写了"网上支付"之类（第 4 小步，算活动时按网上付）
  sms?: {
    bank: string;
    tail: string;
    preauth: boolean;
    byModel: boolean;
    online?: boolean;
  };
  // 商户不在常见商户表里时，模型猜的类别（第 4 小步，项目主人选的）。记下是给哪个商户名猜的：
  // 商户名后来变了（短信先到、Apple Pay 后到会换成 Apple Pay 的名字），就重新判断。null 表示模型也说不准
  categoryGuess?: { merchant: string; category: MerchantCategory | null };
  rebate?: Rebate; // 这笔消费实际返了多少（工行返利短信，M5 第 2 小步）
  checked?: StatementCheck; // 和账单核对过、用户确认了什么（M5 第 5 小步）
  status: TransactionStatus;
  history: TransactionEvent[]; // 状态什么时候、因为什么变的（出错时能查）
}

export const seenBy = (t: Transaction): TransactionSource[] =>
  t.seenBy ?? [t.source];

export const OWNER_ID = "owner";

// 交易页上几个操作（选卡、补录、确认、删掉）的结果
export type ActionResult = { ok: true } | { ok: false; error: string };
