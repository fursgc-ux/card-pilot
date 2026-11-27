// 一次问答的完整流程（日常 + 大额基础版）：
//   理解（红线拦截 + 模型抽字段）→ 判断时态 → 信息够不够 → 规则计算 → 整理资料清单
//   → 模型写解释 → 数字核对，对不上就换成模板
// "其他"类问题（查进度、问规则）是第 4b 步，现在先固定回复。
// deps 可以替换成假的理解和解释，单元测试不用真的调模型。

import { buildFacts, templateAnswer } from "./answer/facts";
import { checkNumbers, type NumberCheck } from "./answer/check-numbers";
import { explain as realExplain } from "./answer/explain";
import type { FxTable } from "./fx";
import { formatMoney } from "./money";
import { recommend, type Library } from "./recommend/engine";
import type { Recommendation, UserState } from "./recommend/types";
import type { Understanding } from "./understand/schema";
import {
  resolveTense,
  toSpendQuery,
  type RecentAutoLog,
} from "./understand/to-query";
import { understand as realUnderstand } from "./understand/understand";

export interface AskContext {
  user: UserState;
  library: Library;
  date: string;
  fx: FxTable;
  recentAutoLog?: RecentAutoLog; // 最近一笔自动记账（M4 接数据库后才有真数据）
}

export type AskKind = "拦截" | "反问" | "已付款" | "推荐" | "暂不支持" | "出错";

export interface AskResult {
  kind: AskKind;
  text: string; // 给用户看的回答
  understanding?: Understanding;
  recommendation?: Recommendation; // 第 5 步页面用它画回答卡片
  facts?: string[]; // 交给模型的资料清单
  check?: NumberCheck; // 模型原文的数字核对结果
  usedTemplate?: boolean; // 是不是用了兜底模板
  ms: { total: number; understand: number; explain?: number };
  tokens: { input: number; output: number };
}

export const OTHER_REPLY =
  '查进度、问规则这类问题马上就支持。现在可以告诉我商户和金额，比如"Coles 58 澳元"，我按卡库里的活动和规则帮你算刷哪张卡最划算。';
const FAILED_REPLY = '这次没听懂，换个说法试试，比如"Coles 58 澳元刷哪张"。';

export async function ask(
  text: string,
  ctx: AskContext,
  deps = { understand: realUnderstand, explain: realExplain },
): Promise<AskResult> {
  const started = Date.now();
  const outcome = await deps.understand(text);
  const tokens = { input: 0, output: 0 };
  const done = (
    result: Omit<AskResult, "ms" | "tokens">,
    explainMs?: number,
  ) => ({
    ...result,
    ms: {
      total: Date.now() - started,
      understand: outcome.ms,
      explain: explainMs,
    },
    tokens,
  });

  if (outcome.kind === "拦截")
    return done({ kind: "拦截", text: outcome.reply });
  if (outcome.kind === "失败")
    return done({ kind: "出错", text: FAILED_REPLY });

  const u = outcome.understanding;
  tokens.input += outcome.tokens.input;
  tokens.output += outcome.tokens.output;
  if (u.intent === "其他")
    return done({ kind: "暂不支持", text: OTHER_REPLY, understanding: u });

  if (resolveTense(u, ctx.recentAutoLog) === "已付款") {
    const log = ctx.recentAutoLog!;
    const card = ctx.library.cards.find((c) => c.id === log.cardId);
    return done({
      kind: "已付款",
      text: `这笔 ${formatMoney(log.amount)} 已经自动记上了（${card?.name ?? "已记账的卡"}），返现进度在交易页能看到。下次付款前问我，我先帮你算好刷哪张。`,
      understanding: u,
    });
  }

  const query = toSpendQuery(u, ctx.date);
  if (!query.ok) {
    const missing = u.missing.length ? u.missing : query.missing;
    return done({
      kind: "反问",
      text: `还想确认一下：${missing.join("；")}？这会影响哪张卡最划算。`,
      understanding: u,
    });
  }

  const recommendation = recommend(query.query, ctx.user, ctx.library, ctx.fx);
  const facts = buildFacts(recommendation, ctx.user, ctx.library);
  const base = {
    kind: "推荐" as const,
    understanding: u,
    recommendation,
    facts,
  };
  try {
    const explained = await deps.explain(text, facts);
    tokens.input += explained.tokens.input;
    tokens.output += explained.tokens.output;
    const check = checkNumbers(explained.text, facts);
    return done(
      check.ok
        ? { ...base, text: explained.text, check, usedTemplate: false }
        : {
            ...base,
            text: templateAnswer(recommendation, ctx.library),
            check,
            usedTemplate: true,
          },
      explained.ms,
    );
  } catch {
    // 解释超时或出错：推荐已经算好了，用模板照样给出结果
    return done({
      ...base,
      text: templateAnswer(recommendation, ctx.library),
      usedTemplate: true,
    });
  }
}
