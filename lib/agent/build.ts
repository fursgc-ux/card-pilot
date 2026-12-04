// 把 Agent 这一轮的结果（解析出的报价、外部优惠、搜索来源）整理成比价卡。
// 卡上的数字全部来自代码。B42 后比价卡上的话一律用模板（text 传空），解释交给主对话的模型；
// 传了模型写的解释时仍要过数字核对，过不了就换成模板。

import { checkNumbers, type NumberCheck } from "../answer/check-numbers";
import type { FxTable } from "../fx";
import { formatMoney } from "../money";
import type { Library } from "../recommend/engine";
import { MAX_MERCHANTS } from "./model";
import { cardLabel, quoteForModel } from "./quote";
import { merchantKey, sitesFor, uniqueSources } from "./sources";
import type {
  AgentAnswer,
  ComparisonRow,
  ExternalDeal,
  QuoteResult,
  WebSource,
} from "./types";

export interface AgentLog {
  quotes: QuoteResult[]; // 按调用顺序
  deals: ExternalDeal[];
}

export interface BuildInput {
  question: string;
  log: AgentLog;
  sources: WebSource[];
  searchSuggestionHtml: string | null;
  text: string;
}

const MAX_DEALS = 3;

// 同一家查了几次（比如先查错、再改），以最后一次为准；顺序按第一次出现，最多 MAX_MERCHANTS 家
export function latestQuotes(quotes: QuoteResult[]): QuoteResult[] {
  const byMerchant = new Map<string, QuoteResult>();
  for (const q of quotes) byMerchant.set(merchantKey(q.quote.merchant), q);
  return [...byMerchant.values()].slice(0, MAX_MERCHANTS);
}

// 去掉 Markdown：页面的气泡不渲染，会把星号原样显示出来
export function plainText(text: string): string {
  return text
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*#+\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function toRow(
  r: QuoteResult,
  sources: WebSource[],
  library: Library,
): ComparisonRow {
  const network = r.best
    ? (library.cards.find((c) => c.id === r.best!.cardId)?.network ?? "")
    : "";
  return {
    merchant: r.quote.merchant,
    product: r.quote.product,
    price: r.quote.price,
    sources: sitesFor(r.quote.merchant, sources),
    bestCard: r.best
      ? {
          cardId: r.best.cardId,
          card: cardLabel(r.best.cardId, library),
          network,
          method: r.best.method,
          saving: r.best.saving,
        }
      : null,
    netCost: r.netCost,
    quote: r.quote,
  };
}

// 模型的解释没过核对、或者没写时，用这段：数字全部来自比价卡
export function templateText(
  rows: ComparisonRow[],
  unsourced: ComparisonRow[] = [],
): string {
  if (rows.length === 0)
    return unsourced.length
      ? "这次没在商家网页上查到确切价格，没法比。告诉我在哪家买、价格多少，我直接帮你算。"
      : "这次没查到能比的价格。告诉我在哪家买、价格多少，我直接帮你算。";
  const top = rows[0];
  const how = top.bestCard
    ? `，用${top.bestCard.card}（${top.bestCard.method}）`
    : "";
  const lead =
    rows.length === 1
      ? `${top.merchant} 标价 ${formatMoney(top.price)}${how}，到手约 ${formatMoney(top.netCost)}`
      : `比下来 ${top.merchant} 到手最低${how}，约 ${formatMoney(top.netCost)}`;
  const skipped = unsourced.length
    ? `${unsourced.map((r) => r.merchant).join("、")} 没查到网页出处，没参与比较。`
    : "";
  return `${lead}。${skipped}网上查到的价格要以商家页面为准。`;
}

// 解释里最先提到的是哪家（按商户名在文字里第一次出现的位置）
export function firstMentioned(
  text: string,
  rows: ComparisonRow[],
): string | null {
  const lower = text.toLowerCase();
  let best: { merchant: string; at: number } | null = null;
  for (const r of rows) {
    const at = lower.indexOf(r.merchant.toLowerCase());
    if (at >= 0 && (!best || at < best.at)) best = { merchant: r.merchant, at };
  }
  return best?.merchant ?? null;
}

export function buildAgentAnswer(
  input: BuildInput,
  library: Library,
  fx: FxTable,
): { answer: AgentAnswer; numberCheck: NumberCheck } {
  const sources = uniqueSources(input.sources);
  const quotes = latestQuotes(input.log.quotes);
  const all = quotes.map((q) => toRow(q, sources, library));
  const rows = all
    .filter((r) => r.sources.length > 0)
    .sort((a, b) => a.netCost.amount - b.netCost.amount);
  const unsourced = all.filter((r) => r.sources.length === 0);
  const seen = new Set<string>();
  const deals = input.log.deals
    .filter((d) => !seen.has(d.title) && seen.add(d.title))
    .slice(0, MAX_DEALS);

  // 解释里能出现的数字：工具交回的结果、外部优惠原文、用户自己说的话
  const facts = [
    input.question,
    ...quotes.map((q) => JSON.stringify(quoteForModel(q, library))),
    ...deals.map((d) => `${d.merchant} ${d.title} ${d.detail}`),
  ];
  const text = plainText(input.text);
  const numberCheck = checkNumbers(text, facts);
  // 模型不知道哪几家因为没出处被剔除了，它说的"最便宜"可能和卡片对不上。
  // 原来只要提到没出处的商家就换模板，第二次评测 8 次里换了 5 次，其中 4 次数字都对；
  // 项目主人选了"保留模型写的解释"（选型 A），改成只看它开头说的那家：
  // 开头那家就是卡片第一名，就保留，再由代码补一句哪几家没参与比较
  const first = firstMentioned(text, [...rows, ...unsourced]);
  const consistent = rows.length > 0 && (!first || first === rows[0].merchant);
  const usedTemplate = !text || !numberCheck.ok || !consistent;
  const skippedNote = unsourced.length
    ? `${unsourced.map((r) => r.merchant).join("、")} 没查到网页出处，没参与比较。`
    : "";

  return {
    answer: {
      kind: "agent_compare",
      rows,
      unsourced,
      deals,
      sources,
      searchSuggestionHtml: input.searchSuggestionHtml,
      text: usedTemplate
        ? templateText(rows, unsourced)
        : `${text}${skippedNote ? `${/[。！？]$/.test(text) ? "" : "。"}${skippedNote}` : ""}`,
      usedTemplate,
      fxNote: `${fx.provider}估算${fx.isFallback ? "（这次用的是备用汇率）" : ""}`,
    },
    numberCheck,
  };
}
