// "其他"类问题的完整流程（第 4b 步，固定流程，不是 Agent）：
//   模型分流（哪类问题、问的哪个活动）→ 代码查事实 → 模型照事实回答 → 数字核对，对不上换模板
// 超出范围、闲聊、要求改规则的，不查卡库，直接固定回复。

import { checkNumbers, type NumberCheck } from "../answer/check-numbers";
import { explain as realExplain } from "../answer/explain";
import type { FxTable } from "../fx";
import type { Library } from "../recommend/engine";
import type { UserState } from "../recommend/types";
import { classify as realClassify, type Classification } from "./classify";
import {
  buildCatalog,
  GUIDE_REPLY,
  outOfScopeReply,
  overviewFacts,
  pairFacts,
  progressFacts,
  ruleFacts,
  templateQa,
} from "./facts";

export interface QaContext {
  user: UserState;
  library: Library;
  date: string;
  fx: FxTable;
}

export interface QaResult {
  kind: "问答" | "暂不支持";
  text: string;
  classification?: Classification;
  facts?: string[];
  check?: NumberCheck;
  usedTemplate?: boolean;
  tokens: { input: number; output: number };
  ms: { classify: number; explain?: number };
}

export const qaDeps = { classify: realClassify, explain: realExplain };

export async function answerQuestion(
  text: string,
  ctx: QaContext,
  deps: typeof qaDeps = qaDeps,
): Promise<QaResult> {
  const catalog = buildCatalog(ctx.user, ctx.library, ctx.date);
  const tokens = { input: 0, output: 0 };

  let classified;
  try {
    classified = await deps.classify(text, catalog);
  } catch {
    // 分流失败：不硬答，告诉用户能问什么
    return { kind: "暂不支持", text: GUIDE_REPLY, tokens, ms: { classify: 0 } };
  }
  const c = classified.classification;
  tokens.input += classified.tokens.input;
  tokens.output += classified.tokens.output;
  const ms = { classify: classified.ms };

  if (c.type === "超出范围")
    return {
      kind: "暂不支持",
      text: outOfScopeReply(c.topic),
      classification: c,
      tokens,
      ms,
    };
  if (c.type === "其他")
    return {
      kind: "暂不支持",
      text: GUIDE_REPLY,
      classification: c,
      tokens,
      ms,
    };

  // 查事实：问到具体活动就查这些活动；只说了卡就列这张卡的活动；都没说就列全部
  const picked = catalog.campaigns.filter((e) =>
    c.campaignIds.includes(e.campaign.id),
  );
  let facts: string[];
  if (picked.length === 0) {
    const entries = c.cardIds.length
      ? catalog.campaigns.filter((e) =>
          e.cards.some((card) => c.cardIds.includes(card.id)),
        )
      : catalog.campaigns;
    facts = overviewFacts(entries, ctx.user);
  } else if (c.type === "查进度") {
    facts = picked.flatMap((e) => progressFacts(e, ctx.user, ctx.fx));
  } else {
    facts = [
      ...picked.flatMap((e) => ruleFacts(e, ctx.user)),
      ...pairFacts(picked),
    ];
  }

  const base = { kind: "问答" as const, classification: c, facts };
  try {
    const explained = await deps.explain(text, facts, "问答");
    tokens.input += explained.tokens.input;
    tokens.output += explained.tokens.output;
    const check = checkNumbers(explained.text, facts);
    return {
      ...base,
      text: check.ok ? explained.text : templateQa(facts),
      check,
      usedTemplate: !check.ok,
      tokens,
      ms: { ...ms, explain: explained.ms },
    };
  } catch {
    return { ...base, text: templateQa(facts), usedTemplate: true, tokens, ms };
  }
}
