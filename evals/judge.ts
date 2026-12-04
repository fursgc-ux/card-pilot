// 模型当裁判（LLM-as-judge）：对照评测题里的"必须讲到 / 不能出现"，判断助手的回答过没过。
// 为什么不用关键词：同一个意思有很多说法，关键词匹配会把说对了的判错。
// 裁判自己也会判错，所以评测脚本会把回答原文打印出来，由人抽查裁判判得准不准。
// 2026-12-04 起裁判换成 Gemini（项目主人选）：原来 DeepSeek 判 DeepSeek，可能偏袒自己的说法；
// 换成另一家的模型，新旧两条路径（/api/ask 和对话版）也用同一个裁判，比较才公平。
// 可以用环境变量 JUDGE_MODEL 换裁判模型。需要 .env.local 里的 GOOGLE_GENERATIVE_AI_API_KEY。

import { google } from "@ai-sdk/google";
import { generateText, Output } from "ai";
import { z } from "zod";

// 用到时再读环境变量：脚本里 .env.local 是在 import 之后才加载的
export function judgeModelId(): string {
  return process.env.JUDGE_MODEL || "gemini-3.8-flash";
}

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
    model: google(judgeModelId()),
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
    // 裁判要判得准，思考档位用默认；比 DeepSeek 慢，放宽到 60 秒
    abortSignal: AbortSignal.timeout(60_000),
  });
  return output;
}

// ===== 和工具结果对不对得上（第 5 小步加，B49）=====
// 数字核对只管数字；"门店首选是工行"（其实是中行）、"单笔超过就不返了，可以拆开付"（其实是每月上限）
// 这类说错的话，数字都对，代码查不出来。让裁判拿工具交回的事实逐句对照，挑出对不上的说法。
// 只在评测里用（每轮多一次调用），结果单独统计、打印理由，由人看原文确认；不算进"整题全对"。

const consistencySchema = z.object({
  issues: z
    .array(
      z.object({
        claim: z.string().describe("助手话里对不上的那句（原样摘出来）"),
        why: z.string().describe("和哪条事实矛盾，或者事实里没有依据"),
      }),
    )
    .describe("没有对不上的就返回空列表"),
});

export type Consistency = z.infer<typeof consistencySchema>;

const CONSISTENCY_PROMPT = `你是评测裁判。给你信用卡助手这一轮的"事实"（规则引擎和工具算出来的，是对的）和"助手的话"。
逐句检查助手的话，挑出和事实矛盾、或者事实里没有依据的具体说法：卡名和它对应的活动、比例、上限是"每笔"还是"每月"、能不能一起拿、要不要报名、门店和网上各自首选哪张、给用户的建议（比如拆开付、换卡）。
只挑具体说错的地方；换个说法、省略了一些事实、语气上的差别都不算。没有问题就返回空列表。不要用你自己的知识判断活动规则，只和给你的事实比。`;

export async function judgeConsistency(
  question: string,
  facts: string[],
  answer: string,
): Promise<Consistency> {
  const { output } = await generateText({
    model: google(judgeModelId()),
    instructions: CONSISTENCY_PROMPT,
    messages: [
      {
        role: "user",
        content: `用户说的话（也算事实，比如用户自己说了某家不收 Apple Pay）：\n${question}\n\n事实：\n${facts.join("\n")}\n\n助手的话：\n${answer}`,
      },
    ],
    output: Output.object({ schema: consistencySchema }),
    temperature: 0,
    maxRetries: 1,
    abortSignal: AbortSignal.timeout(60_000),
  });
  return output;
}
