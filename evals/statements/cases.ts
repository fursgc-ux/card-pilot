// 账单截图评测集（M5 第 3 小步）：9 张假的账单明细截图，每家银行 2 张调试、1 张验收。
// 项目主人定（2026-12-07）：只用假截图，不碰真实账单。版式照 docs/调研-银行账单截图.md 做，查不到的地方是猜的（guessed）。
// 这里的数据是人手写的：截图由它画出来（scripts/make-statements.ts），它同时就是标准答案。
// 每张都放了干扰：应还款额、最低还款、可用额度、卡尾号这些不是交易，不能读成一行；最底下截到一半的那行（cut）不算。
// 规矩和对话评测一样：调试集用来改提示词，验收集平时不看、不调，定版时才跑。

import type { Money } from "../../lib/money";
import type { StatementRowType } from "../../lib/statement/types";

export type Bank = "建设银行" | "工商银行" | "中国银行";

export interface CaseRow {
  date: string; // YYYY-MM-DD，截图上那个日期
  description: string; // 截图上显示的描述（太长被截断的，就是截断后的样子）
  amount: Money; // 入账金额，正数
  original?: Money; // 建行人民币入账卡：下面那行小字的原币金额
  type: StatementRowType;
}

export interface StatementCase {
  id: string;
  split: "调试" | "验收";
  bank: Bank;
  tests: string; // 这张主要考什么
  header: {
    card: string; // 卡名和尾号（只有后四位）
    period: string; // 账单月份或"未出账单"
    tab: "已出账单" | "未出账单";
    due?: string; // 本期应还（干扰项）
    minDue?: string; // 最低还款（干扰项）
    dueDate?: string; // 到期还款日（干扰项）
    limit?: string; // 可用额度（干扰项）
  };
  rows: CaseRow[]; // 标准答案，按截图上从上到下的顺序
  cut?: Omit<CaseRow, "type"> & { label: string }; // 最底下截到一半的那行：不算交易
  guessed?: string; // 哪里是猜的
}

const aud = (amount: number): Money => ({ amount, currency: "AUD" });
const cny = (amount: number): Money => ({ amount, currency: "CNY" });

export const statementCases: StatementCase[] = [
  // ===== 建行：人民币入账，下面小字是原币；返现单独一行，英文写法（官方：CCB CX MUSE 1pct Rebate） =====
  {
    id: "ccb-1",
    split: "调试",
    bank: "建设银行",
    tests:
      "人民币入账带原币；返现、还款、退货各一行；头部有应还、最低还款、可用额度",
    header: {
      card: "畅享留学卡 尾号2046",
      period: "2026年11月账单（10.26–11.25）",
      tab: "已出账单",
      due: "¥3,456.78",
      minDue: "¥345.68",
      dueDate: "2026-12-15",
      limit: "¥28,500.00",
    },
    rows: [
      {
        date: "2026-11-24",
        description: "UBER *TRIP",
        amount: cny(8427),
        original: aud(1840),
        type: "purchase",
      },
      {
        date: "2026-11-21",
        description: "CCB CX MUSE 1pct Rebate",
        amount: cny(42),
        type: "cashback",
      },
      {
        date: "2026-11-20",
        description: "PAFU MELBOURNE AU",
        amount: cny(7328),
        original: aud(1600),
        type: "purchase",
      },
      {
        date: "2026-11-17",
        description: "还款",
        amount: cny(100000),
        type: "repayment",
      },
      {
        date: "2026-11-15",
        description: "DELICIOUS FOODCRAFT MELBOURNE AU",
        amount: cny(7818),
        original: aud(1707),
        type: "purchase",
      },
      {
        date: "2026-11-12",
        description: "WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU",
        amount: cny(19282),
        original: aud(4210),
        type: "purchase",
      },
      {
        date: "2026-11-10",
        description: "WOOLWORTHS/UNDERCROFT LEVMELBOURNE AU",
        amount: cny(1832),
        original: aud(400),
        type: "refund",
      },
    ],
  },
  {
    id: "ccb-2",
    split: "调试",
    bank: "建设银行",
    tests:
      "未出账单；同一天同一家店两笔一样的钱；两种返现；短信费；最底下一行截了一半",
    header: {
      card: "畅享留学卡 尾号2046",
      period: "未出账单（11.26 起）",
      tab: "未出账单",
      limit: "¥26,890.12",
    },
    rows: [
      {
        date: "2026-12-03",
        description: "COLES 0123 STH MELBOURNE AU",
        amount: cny(11634),
        original: aud(2540),
        type: "purchase",
      },
      {
        date: "2026-12-03",
        description: "COLES 0123 STH MELBOURNE AU",
        amount: cny(11634),
        original: aud(2540),
        type: "purchase",
      },
      {
        date: "2026-12-01",
        description: "CCB STUDY DINING 5PCT REBATE",
        amount: cny(987),
        type: "cashback",
      },
      {
        date: "2026-11-29",
        description: "CCB CX MUSE 1pct Rebate",
        amount: cny(193),
        type: "cashback",
      },
      {
        date: "2026-11-27",
        description: "JB HI-FI MELBOURNE CBD AU",
        amount: cny(130530),
        original: aud(28500),
        type: "purchase",
      },
      {
        date: "2026-11-26",
        description: "短信通知费",
        amount: cny(300),
        type: "other",
      },
    ],
    cut: {
      date: "2026-11-26",
      description: "MYKI TOPUP CARLTON AU",
      amount: cny(9160),
      original: aud(2000),
      label: "交易日",
    },
    guessed: "餐饮商超 5% 返现那一行的英文写法是猜的（官方只查到 1% 的写法）",
  },
  {
    id: "ccb-3",
    split: "验收",
    bank: "建设银行",
    tests: "同一家店同一天一笔消费一笔退货；两种返现；大额还款",
    header: {
      card: "畅享留学卡 尾号2046",
      period: "2026年10月账单（09.26–10.25）",
      tab: "已出账单",
      due: "¥1,987.65",
      minDue: "¥198.77",
      dueDate: "2026-11-15",
      limit: "¥30,000.00",
    },
    rows: [
      {
        date: "2026-10-24",
        description: "WOOLWORTHS METRO 1234 CARLTON AU",
        amount: cny(5770),
        original: aud(1260),
        type: "purchase",
      },
      {
        date: "2026-10-22",
        description: "CCB CX MUSE 1pct Rebate",
        amount: cny(58),
        type: "cashback",
      },
      {
        date: "2026-10-19",
        description: "TARGET 5012 MELBOURNE AU",
        amount: cny(14610),
        original: aud(3190),
        type: "purchase",
      },
      {
        date: "2026-10-19",
        description: "TARGET 5012 MELBOURNE AU",
        amount: cny(4580),
        original: aud(1000),
        type: "refund",
      },
      {
        date: "2026-10-15",
        description: "还款",
        amount: cny(200000),
        type: "repayment",
      },
      {
        date: "2026-10-03",
        description: "UNIMELB PARKING",
        amount: cny(1832),
        original: aud(400),
        type: "purchase",
      },
      {
        date: "2026-10-01",
        description: "CCB STUDY DINING 5PCT REBATE",
        amount: cny(412),
        type: "cashback",
      },
    ],
    guessed: "餐饮商超 5% 返现那一行的英文写法是猜的",
  },

  // ===== 工行：澳元账户（币种只写在顶上的切换栏里）；支出带"-"，收入带"+"；返利叫"消费返利"（短信里的叫法） =====
  {
    id: "icbc-1",
    split: "调试",
    bank: "工商银行",
    tests: "币种只在顶上的切换栏；收入、支出用正负号；两条消费返利；还款",
    header: {
      card: "环球旅行 Plus 金卡 尾号7731",
      period: "2026年11月账单",
      tab: "已出账单",
      due: "AUD 456.78",
      dueDate: "2026-12-25",
      limit: "¥40,000.00",
    },
    rows: [
      {
        date: "2026-11-29",
        description: "消费返利",
        amount: aud(170),
        type: "cashback",
      },
      {
        date: "2026-11-28",
        description: "COLES 0123 STH MELBOUR",
        amount: aud(8500),
        type: "purchase",
      },
      {
        date: "2026-11-25",
        description: "消费返利",
        amount: aud(51),
        type: "cashback",
      },
      {
        date: "2026-11-24",
        description: "WOOLWORTHS 3355 SOUTHBAN",
        amount: aud(2530),
        type: "purchase",
      },
      {
        date: "2026-11-20",
        description: "还款",
        amount: aud(30000),
        type: "repayment",
      },
      {
        date: "2026-11-18",
        description: "MYKI TOPUP CARLTON",
        amount: aud(2000),
        type: "purchase",
      },
    ],
    guessed: 'App 账单里返利那一行叫"消费返利"是照短信猜的',
  },
  {
    id: "icbc-2",
    split: "调试",
    bank: "工商银行",
    tests: "网上支出；太长被截断的商户名；退货算收入；最底下一行截了一半",
    header: {
      card: "环球旅行 Plus 金卡 尾号7731",
      period: "未出账单",
      tab: "未出账单",
      limit: "¥38,512.40",
    },
    rows: [
      {
        date: "2026-12-05",
        description: "WOOLWORTHS ONLINE",
        amount: aud(4560),
        type: "purchase",
      },
      {
        date: "2026-12-05",
        description: "消费返利",
        amount: aud(91),
        type: "cashback",
      },
      {
        date: "2026-12-04",
        description: "UBER *EATS PENDING HELP.UB…",
        amount: aud(3215),
        type: "purchase",
      },
      {
        date: "2026-12-02",
        description: "JB HI-FI ONLINE",
        amount: aud(4900),
        type: "refund",
      },
      {
        date: "2026-12-01",
        description: "ALDI 59 FLEMINGTON",
        amount: aud(1485),
        type: "purchase",
      },
    ],
    cut: {
      date: "2026-12-01",
      description: "COLES 0711 FLEMINGTON",
      amount: aud(1260),
      label: "POS支出",
    },
    guessed: 'App 账单里返利那一行叫"消费返利"是照短信猜的',
  },
  {
    id: "icbc-3",
    split: "验收",
    bank: "工商银行",
    tests: "同一天同一家店两笔一样的钱；手续费；还款",
    header: {
      card: "环球旅行 Plus 金卡 尾号7731",
      period: "2026年10月账单",
      tab: "已出账单",
      due: "AUD 198.35",
      dueDate: "2026-11-25",
      limit: "¥40,000.00",
    },
    rows: [
      {
        date: "2026-10-30",
        description: "消费返利",
        amount: aud(64),
        type: "cashback",
      },
      {
        date: "2026-10-29",
        description: "WOOLWORTHS 3355 SOUTHBAN",
        amount: aud(3200),
        type: "purchase",
      },
      {
        date: "2026-10-27",
        description: "取现手续费",
        amount: aud(500),
        type: "other",
      },
      {
        date: "2026-10-21",
        description: "COLES 0123 STH MELBOUR",
        amount: aud(6450),
        type: "purchase",
      },
      {
        date: "2026-10-21",
        description: "COLES 0123 STH MELBOUR",
        amount: aud(6450),
        type: "purchase",
      },
      {
        date: "2026-10-10",
        description: "还款",
        amount: aud(50000),
        type: "repayment",
      },
    ],
    guessed: 'App 账单里返利那一行叫"消费返利"是照短信猜的',
  },

  // ===== 中行：澳元卡，金额前写 AUD；返还、还款带"-"。返现行是按项目主人定的简化猜的（真实是消费金） =====
  {
    id: "boc-1",
    split: "调试",
    bank: "中国银行",
    tests: "金额前写币种；返现、还款带负号；货币转换费；同一天两行",
    header: {
      card: "长城卓隽留学卡（澳元） 尾号5520",
      period: "2026/11 账单",
      tab: "已出账单",
      due: "AUD 321.00",
      minDue: "AUD 32.10",
      dueDate: "2026-12-10",
    },
    rows: [
      {
        date: "2026-11-24",
        description: "境外消费返现",
        amount: aud(55),
        type: "cashback",
      },
      {
        date: "2026-11-22",
        description: "BUNNINGS 365000 COLLINGW",
        amount: aud(4780),
        type: "purchase",
      },
      {
        date: "2026-11-15",
        description: "还款",
        amount: aud(20000),
        type: "repayment",
      },
      {
        date: "2026-11-08",
        description: "myki t",
        amount: aud(280),
        type: "purchase",
      },
      {
        date: "2026-11-07",
        description: "ALDI S",
        amount: aud(1820),
        type: "purchase",
      },
      {
        date: "2026-11-07",
        description: "货币转换费",
        amount: aud(30),
        type: "other",
      },
    ],
    guessed:
      "返现那一行整行是猜的：中行返的其实是消费金，项目主人定按普通返现简化",
  },
  {
    id: "boc-2",
    split: "调试",
    bank: "中国银行",
    tests: "未出账单；同一天两条返现；退款带负号；最底下一行截了一半",
    header: {
      card: "长城卓隽留学卡（澳元） 尾号5520",
      period: "未出账单",
      tab: "未出账单",
      limit: "AUD 4,812.06",
    },
    rows: [
      {
        date: "2026-12-05",
        description: "ALDI S",
        amount: aud(1820),
        type: "purchase",
      },
      {
        date: "2026-12-04",
        description: "境外消费返现",
        amount: aud(62),
        type: "cashback",
      },
      {
        date: "2026-12-04",
        description: "境外消费返现",
        amount: aud(25),
        type: "cashback",
      },
      {
        date: "2026-12-02",
        description: "CHEMIST WAREHOUSE 3000",
        amount: aud(2399),
        type: "purchase",
      },
      {
        date: "2026-12-01",
        description: "THE ICONIC",
        amount: aud(5995),
        type: "refund",
      },
      {
        date: "2026-12-01",
        description: "PTV MYKI",
        amount: aud(1000),
        type: "purchase",
      },
    ],
    cut: {
      date: "2026-11-30",
      description: "KMART 1083 MELBOURNE",
      amount: aud(1500),
      label: "Apple Pay",
    },
    guessed: "返现行是按简化猜的",
  },
  {
    id: "boc-3",
    split: "验收",
    bank: "中国银行",
    tests: "返现、还款带负号；货币转换费；普通消费",
    header: {
      card: "长城卓隽留学卡（澳元） 尾号5520",
      period: "2026/10 账单",
      tab: "已出账单",
      due: "AUD 214.85",
      minDue: "AUD 21.49",
      dueDate: "2026-11-10",
    },
    rows: [
      {
        date: "2026-10-28",
        description: "境外消费返现",
        amount: aud(112),
        type: "cashback",
      },
      {
        date: "2026-10-26",
        description: "WOOLWORTHS 3355 SOUTHBAN",
        amount: aud(3740),
        type: "purchase",
      },
      {
        date: "2026-10-20",
        description: "还款",
        amount: aud(15000),
        type: "repayment",
      },
      {
        date: "2026-10-18",
        description: "KMART 1083 MELBOURNE",
        amount: aud(1500),
        type: "purchase",
      },
      {
        date: "2026-10-18",
        description: "货币转换费",
        amount: aud(15),
        type: "other",
      },
      {
        date: "2026-10-02",
        description: "UBER *TRIP",
        amount: aud(2130),
        type: "purchase",
      },
    ],
    guessed: "返现行是按简化猜的",
  },
];
