// 模型当裁判（LLM-as-judge）：对照评测题里的"必须讲到 / 不能出现"，判断助手的回答过没过。
// 为什么不用关键词：同一个意思有很多说法，关键词匹配会把说对了的判错。
// 裁判自己也会判错，所以评测脚本会把回答原文打印出来，由人抽查裁判判得准不准。
// 局限：裁判和被评的是同一个模型，可能偏袒自己的说法；以后可以换另一家模型当裁判对比。

import { generateText, Output } from "ai";
import { z } from "zod";
import { chatModel, FAST_OPTIONS } from "../lib/llm";

const verdictSchema = z.object({
  mustMention: z.array(
    z.object({
      ok: z.boolean().describe("回答里讲到了这个要点"),
      why: z.string().describe("一句话理由"),
    }),
  ),
  mustNotMention: z.array(
    z.object({
      violated: z.boolean().describe("回答里出现了这个不该出现的内容"),
      why: z.string().describe("一句话理由"),
    }),
  ),
});

export type Verdict = z.infer<typeof verdictSchema>;

const JUDGE_PROMPT = `你是评测裁判。给你用户的问题、助手的回答，以及两份清单：
- 必须讲到：回答要表达出每一条的意思。说法可以不同，意思讲到就算；只讲了一半、或者讲反了，不算。
- 不能出现：回答不能表达出这些意思。如果回答是在否定它（比如"建行 5% 不适用于这笔"），不算出现。
两份清单都按原来的顺序逐条判断，每条给一句理由。只看回答本身，不要用你自己的知识去判断回答对不对。`;

export async function judge(
  question: string,
  answer: string,
  mustMention: string[],
  mustNotMention: string[],
): Promise<Verdict> {
  const list = (items: string[]) =>
    items.length
      ? items.map((item, i) => `${i + 1}. ${item}`).join("\n")
      : "（无）";
  const { output } = await generateText({
    model: chatModel(),
    instructions: JUDGE_PROMPT,
    messages: [
      {
        role: "user",
        content: `用户的问题：${question}\n\n助手的回答：${answer}\n\n必须讲到：\n${list(mustMention)}\n\n不能出现：\n${list(mustNotMention)}`,
      },
    ],
    output: Output.object({ schema: verdictSchema }),
    temperature: 0,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(15_000),
    providerOptions: FAST_OPTIONS,
  });
  return output;
}
