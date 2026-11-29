// 一次问答的完整流程（日常 + 大额基础版）：
//   理解（红线拦截 + 模型抽字段）→ 判断时态 → 信息够不够 → 规则计算 → 整理资料清单
//   → 模型写解释 → 数字核对，对不上就换成模板
// "其他"类问题（查进度、问规则、超出范围）走 lib/qa/answer.ts：模型分流 → 代码查事实 → 模型回答 → 数字核对。
// 分流和理解同时发出（并行），"其他"类问题少等一轮；红线拦截在两者之前。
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
import { answerQuestion, qaDeps } from "./qa/answer";
import { buildCatalog } from "./qa/facts";
import { screenInput } from "./understand/guard";
import type { Classification } from "./qa/classify";

export interface AskContext {
  user: UserState;
  library: Library;
  date: string;
  fx: FxTable;
  recentAutoLog?: RecentAutoLog; // 最近一笔自动记账（M4 接数据库后才有真数据）
}

export type AskKind =
  "拦截" | "反问" | "已付款" | "推荐" | "问答" | "暂不支持" | "出错";

export interface AskResult {
  kind: AskKind;
  text: string; // 给用户看的回答
  understanding?: Understanding;
  recommendation?: Recommendation; // 第 5 步页面用它画回答卡片
  facts?: string[]; // 交给模型的资料清单
  check?: NumberCheck; // 模型原文的数字核对结果
  usedTemplate?: boolean; // 是不是用了兜底模板
  classification?: Classification; // "其他"类问题：模型判的问题类型和挑出的活动
  ms: {
    total: number;
    understand: number;
    classify?: number;
    explain?: number;
  };
  tokens: { input: number; output: number };
}

const FAILED_REPLY = '这次没听懂，换个说法试试，比如"Coles 58 澳元刷哪张"。';

// 理解、分流、解释都可以换成假的，单元测试不用真的调模型
const defaultDeps = {
  understand: realUnderstand,
  explain: realExplain,
  classify: qaDeps.classify,
};

// 记下一个还在跑的调用：跑完了能随时取到结果，失败了当作 null
function track<T>(promise: Promise<T>) {
  let value: T | null = null;
  const settled = promise.then(
    (v) => (value = v),
    () => null,
  );
  return { settled, current: () => value };
}

export async function ask(
  text: string,
  ctx: AskContext,
  overrides: Partial<typeof defaultDeps> = {},
): Promise<AskResult> {
  const deps = { ...defaultDeps, ...overrides };
  const started = Date.now();
  const tokens = { input: 0, output: 0 };

  // 红线拦截放在最前面：后面两路模型调用都在这之后才发出，卡号、验证码不会被带给任何一路
  const guard = screenInput(text);
  if (guard.blocked)
    return {
      kind: "拦截",
      text: guard.reply!,
      ms: { total: Date.now() - started, understand: 0 },
      tokens,
    };

  // 第 4b 步选型 A：理解和分流同时发出。
  // 判成"其他"时，分流结果已经在路上，少等一轮；判成日常时不用它，但这次调用的钱照样花了
  const catalog = buildCatalog(ctx.user, ctx.library, ctx.date);
  const classifying = track(deps.classify(text, catalog));
  const outcome = await deps.understand(text);

  // 收尾：日常这类不用分流结果的回答，如果分流已经跑完，把它的用量也算进去（没跑完的算不到，成本略微少估）
  const done = (
    result: Omit<AskResult, "ms" | "tokens">,
    explainMs?: number,
    classifyCounted = false,
  ): AskResult => {
    const extra = classifyCounted ? null : classifying.current();
    return {
      ...result,
      ms: {
        total: Date.now() - started,
        understand: outcome.ms,
        classify: classifying.current()?.ms,
        explain: explainMs,
      },
      tokens: extra
        ? {
            input: tokens.input + extra.tokens.input,
            output: tokens.output + extra.tokens.output,
          }
        : tokens,
    };
  };

  if (outcome.kind === "拦截")
    return done({ kind: "拦截", text: outcome.reply });
  if (outcome.kind === "失败")
    return done({ kind: "出错", text: FAILED_REPLY });

  const u = outcome.understanding;
  tokens.input += outcome.tokens.input;
  tokens.output += outcome.tokens.output;
  if (u.intent === "其他") {
    // 分流早就发出去了，这里直接等它的结果；分流失败时让问答流程按"分流出错"处理
    const pending = async () => {
      const result = await classifying.settled;
      if (!result) throw new Error("分流失败");
      return result;
    };
    const qa = await answerQuestion(
      text,
      { user: ctx.user, library: ctx.library, date: ctx.date, fx: ctx.fx },
      { classify: pending, explain: deps.explain },
    );
    tokens.input += qa.tokens.input;
    tokens.output += qa.tokens.output;
    return done(
      {
        kind: qa.kind,
        text: qa.text,
        understanding: u,
        classification: qa.classification,
        facts: qa.facts,
        check: qa.check,
        usedTemplate: qa.usedTemplate,
      },
      qa.ms.explain,
      true,
    );
  }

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
