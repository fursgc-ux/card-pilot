// Agent 比价（M3 第 6 步）的输入和输出。
// 比价卡上的每个数字都由代码算：价格取自 Agent 交给 compute_saving 的数，出处取自搜索来源，
// 省多少、到手成本由规则引擎算。模型只写一两句解释，照样做数字核对。

import type { Money } from "../money";
import type {
  CardOption,
  MerchantCategory,
  PaymentMethod,
  Recommendation,
} from "../recommend/types";

// Agent 在网上查到的一家报价
export interface PriceQuote {
  merchant: string; // 商户英文官方名称，如 JB Hi-Fi、Apple
  product: string; // 商品，带型号和配置，如"MacBook Air 13 寸 M5 16GB/256GB"
  price: Money; // 标价
  category?: MerchantCategory;
  channel: "线下" | "线上";
  applePayAccepted: boolean;
}

// 一家报价交给规则引擎算完的结果
export interface QuoteResult {
  quote: PriceQuote;
  rec: Recommendation;
  priceCny: Money; // 标价换成人民币（估算）
  best: CardOption | null; // 最省的那张卡；用户没有卡时为 null
  netCost: Money; // 到手成本 = 标价换成人民币 − 最省那张卡省下的钱
}

// 和刷卡无关的外部优惠，如教育优惠、以旧换新。来自网页，一律"需核实"
export interface ExternalDeal {
  merchant: string;
  title: string;
  detail: string;
}

export interface WebSource {
  site: string; // 网站名，如 jbhifi.com.au
  url: string;
}

// 比价卡的一行
export interface ComparisonRow {
  merchant: string;
  product: string;
  price: Money; // 网上查到的标价（需核实）
  sources: string[]; // 能对上这家商户的来源网站；空表示没找到这家的网页出处，不参与比较
  bestCard: {
    cardId: string;
    card: string;
    network: string; // 小卡面上显示的卡组织
    method: PaymentMethod;
    saving: Money;
  } | null;
  netCost: Money;
  quote: PriceQuote; // 用户改价格时（第 6b 步），拿它换个价格重算
  userPrice?: boolean; // 价格是用户自己填的（"价格不对？改一下"），不再标"需核实"
}

export interface AgentAnswer {
  kind: "agent_compare";
  rows: ComparisonRow[]; // 找得到商家网页出处的，参与比较，按到手成本从低到高
  // 找不到出处的价格（多半是模型凭记忆写的，第 6a 步评测发现）：单独列出，不参与比较。
  // PRD：数字只来自工具的结果或带出处的网页
  unsourced: ComparisonRow[];
  deals: ExternalDeal[];
  sources: WebSource[];
  searchSuggestionHtml: string | null; // Google 要求用了搜索就显示它给的搜索建议
  text: string; // 模型写的解释（数字核对过；没过就用模板）
  usedTemplate: boolean;
  fxNote: string;
}
