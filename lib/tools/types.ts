// 工具层（M3 第 6 步重构，PRD 7.0）：把现有能力包装成主 Agent 能调用的工具。
// 每个工具：名字、说明、输入格式（zod）、run()。输入输出都是普通 JSON，
// 以后套一层 MCP 外壳就能给别的 Agent 用（开发进度第 6 步可选项）。
//
// 工具层守三件事：
// 1. 钱只由代码算：工具调规则引擎，交回格式化好的事实；
// 2. 参数由代码校验：金额要在用户说过的话里、商户类别按常见商户表、活动 id 要在用户的清单里；
// 3. 结果确定：同样的输入，得到同样的卡片和事实。

import type { AgentAnswer } from "../agent/types";
import type { FxTable } from "../fx";
import type { Money } from "../money";
import type { Library } from "../recommend/engine";
import type { UserState } from "../recommend/types";
import type { Answer } from "../types";

// 最近一笔自动记账（PRD F2 时态歧义：用户说"刚刚刷了"，10 分钟内有同币种同金额的记账，才算已付款）
export interface RecentAutoLog {
  cardId: string;
  amount: Money;
  minutesAgo: number;
}

export interface ToolContext {
  user: UserState;
  library: Library;
  fx: FxTable;
  date: string;
  // 本次对话里用户说过的所有话（拼在一起）。校验金额用：模型交来的金额必须在这里出现过（B27）
  userText: string;
  // 本次会话里用户说过的每句话（按顺序，拦下的不算）；要分清"最新一句"和"上一句"时用（B47）
  userMessages?: string[];
  // 最近一笔自动记账（PRD F2 时态歧义；M4 接上交易数据后才有真数据，现在只有评测会传）
  recentAutoLog?: RecentAutoLog;
  // 拿不到用户原话（MCP 调用方没给，第 6 步重构第 6 小步）：
  // "金额、商户、渠道是不是用户说的"这几项核对没法做，照调用方给的参数算，结果里注明没核对过
  inputUnverified?: boolean;
}

export interface ToolOutput {
  // 交给模型看的事实：一行一条，数字都已由代码算好、格式化好。
  // 也是核对模型回答的标准：回答里的数字必须能在这里找到
  facts: string[];
  // 代码校验做了什么（如"金额 600 不在用户说过的话里，当作没说"）：告诉模型，也记进日志
  checks: string[];
  // 页面上画的卡片（生成式界面）：工具一返回就显示，不等模型写完
  card?: Answer | AgentAnswer | null;
  // 规则类事实的出处（活动来源的网址或 App 内路径），回答里可以附上
  sources?: { title: string; where: string }[];
  // 代码给的快捷按钮（如缺"门店还是网上"时给"门店付 / 网上付"），不靠模型想起来调 quick_replies
  quickReplies?: string[];
  // 代码校验后没有执行（如用户没问在哪买却要比价，B47）：页面不画这一部分
  skipped?: boolean;
}
