// 【旧版流程，页面已不用】2026-12-05 首页换成对话版（lib/chat/），/api/ask、/api/agent 已删。
// 这里只留给 npm run eval 当对照基线（新旧同一套题比），第 7 步评测报告写完后一起删。
//
// 一次问答的完整流程（日常 + 大额基础版）：
//   理解（红线拦截 + 模型抽字段）→ 判断时态 → 信息够不够 → 规则计算 → 整理资料清单
//   → 模型写解释 → 数字核对，对不上就换成模板
// "其他"类问题（查进度、问规则、超出范围）走 lib/qa/answer.ts：模型分流 → 代码查事实 → 模型回答 → 数字核对。
// 分流和理解同时发出（并行），"其他"类问题少等一轮；红线拦截在两者之前。
// deps 可以替换成假的理解和解释，单元测试不用真的调模型。

import { buildFacts, templateAnswer } from "./answer/facts";
import { buildOpenPlan } from "./answer/open-plan";
import { toDailyAnswer, toPlanAnswer } from "./answer/view";
import { checkNumbers, type NumberCheck } from "./answer/check-numbers";
import { explain as realExplain } from "./answer/explain";
import type { FxTable } from "./fx";
import { formatMoney } from "./money";
import { recommend, type Library } from "./recommend/engine";
import type { Recommendation, UserState } from "./recommend/types";
import type { Answer } from "./types";
import type { Understanding } from "./understand/schema";
import {
  resolveTense,
  toSpendQuery,
  type RecentAutoLog,
} from "./understand/to-query";
import { understand as realUnderstand } from "./understand/understand";
import type { Previous } from "./understand/prompt";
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
  previous?: Previous; // 用户在回答上一次的反问：原来的问题和反问（B28）
}

export type AskKind =
  | "拦截"
  | "反问"
  | "待补充" // 信息不全：先给"先看看"方案卡，再请用户补充
  | "已付款"
  | "推荐"
  | "问答"
  | "暂不支持"
  | "出错";

export interface AskResult {
  kind: AskKind;
  text: string; // 给用户看的回答
  understanding?: Understanding;
  recommendation?: Recommendation;
  card?: Answer; // 页面上显示的卡片（结论卡 / 方案卡），全部由代码生成
  facts?: string[]; // 交给模型的资料清单
  check?: NumberCheck; // 模型原文的数字核对结果
  usedTemplate?: boolean; // 是不是用了兜底模板
  classification?: Classification; // "其他"类问题：模型判的问题类型和挑出的活动
  // 购物咨询（问在哪买、怎么买最划算）：页面拿到这个回答后，再去 /api/agent 联网比价（第 6b 步）。
  // 按问的是什么启动，不按金额；只问刷哪张卡的不联网
  agent?: boolean;
  ms: {
    total: number;
    understand: number;
    classify?: number;
    card?: number; // 从开始到结论算好（页面可以先显示结论卡）的时间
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

// 流程中途的通知：规则一算完就告诉调用方，页面先显示结论卡，不用等模型写完解释（第 5 步选型 B）
export interface AskHooks {
  // 卡片一生成就通知（日常是结论卡，大额是方案卡，信息不全是"先看看"方案卡），页面先显示，不用等模型写解释
  // agent：这是购物咨询，页面拿到卡片就可以去联网比价，不用等解释写完（第 6b 步）
  onCard?: (card: Answer, extra: { agent: boolean }) => void;
}

export async function ask(
  text: string,
  ctx: AskContext,
  overrides: Partial<typeof defaultDeps> = {},
  hooks: AskHooks = {},
): Promise<AskResult> {
  const deps = { ...defaultDeps, ...overrides };
  const started = Date.now();
  const tokens = { input: 0, output: 0 };

  // 红线拦截放在最前面：后面两路模型调用都在这之后才发出，卡号、验证码不会被带给任何一路
  // 回答反问时，"原来的问题 + 补充"才是完整的意思；拦截、分流、解释都用完整的这句
  const fullText = ctx.previous ? `${ctx.previous.question}\n${text}` : text;
  const guard = screenInput(fullText);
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
  const classifying = track(deps.classify(fullText, catalog));
  const outcome = await deps.understand(text, ctx.previous);
  const timing: { card?: number } = {}; // 结论算好的时间，推荐这条路才有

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
        card: timing.card,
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
      fullText,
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
    // 信息不全也不卡住：先按现在知道的给方案（门店、网上分别怎么刷），再请用户补充（B29）。
    // 补充时用代码写好的问法（"在门店付还是网上付"），比模型的"购买渠道"清楚（B28）
    const missing = query.missing;
    const agent = u.shoppingAdvice;
    const card = buildOpenPlan(
      {
        amount: query.amount,
        currency: u.currency ?? "AUD",
        merchant: u.merchant ?? undefined,
        category: u.category ?? undefined,
        region: u.region ?? "澳大利亚",
        channel: u.channel,
        applePayAccepted: u.applePayAccepted,
        date: ctx.date,
        agent,
      },
      missing,
      ctx.user,
      ctx.library,
      ctx.fx,
    );
    hooks.onCard?.(card, { agent });
    return done({
      kind: "待补充",
      // 购物咨询要去联网查价格，就不让用户自己报价格了
      text: agent
        ? "先按现在知道的给你比了一下各张卡，接着去网上查各家的价格。"
        : `先按现在知道的给你比了一下各张卡。告诉我${missing.join("、")}，我帮你算具体能省多少。`,
      understanding: u,
      card,
      agent,
    });
  }

  const recommendation = recommend(query.query, ctx.user, ctx.library, ctx.fx);
  timing.card = Date.now() - started;
  // 大额、提前计划的消费出方案卡（不放"就用这张"），日常消费出结论卡（省不了钱时没有卡）
  const card =
    (u.intent === "大额"
      ? toPlanAnswer(recommendation, ctx.library)
      : toDailyAnswer(recommendation, ctx.library)) ?? undefined;
  if (card) hooks.onCard?.(card, { agent: u.shoppingAdvice });
  const facts = buildFacts(recommendation, ctx.user, ctx.library);
  const base = {
    kind: "推荐" as const,
    understanding: u,
    recommendation,
    card,
    facts,
    agent: u.shoppingAdvice,
  };
  try {
    const explained = await deps.explain(fullText, facts);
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
