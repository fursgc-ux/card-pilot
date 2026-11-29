// 搜索来源：Gemini 给的链接是 Google 的跳转地址，网站名在标题里（如 jbhifi.com.au）。
// 比价卡每一行都要标出处：找得到这家商户自己的网站，就写网站名；找不到就明说"没找到这家的网页出处"。
// 这是对网上价格的一道粗核对（选型 2A）：价格本身仍然标"需核实"，用户可以改。

import type { WebSource } from "./types";

const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const GOOGLE_REDIRECT = "vertexaisearch.cloud.google.com";

export function siteOf(url: string, title?: string): string {
  if (title && DOMAIN.test(title.trim())) return title.trim().toLowerCase();
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    if (host !== GOOGLE_REDIRECT) return host;
  } catch {}
  return title?.trim() || "未知网站";
}

// 同一个网站只留一条
export function uniqueSources(sources: WebSource[]): WebSource[] {
  const seen = new Set<string>();
  return sources.filter((s) => !seen.has(s.site) && seen.add(s.site));
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
// 域名里不代表商家的部分
const NOT_A_NAME = new Set(["www", "com", "net", "org", "edu", "gov", "shop"]);
// 商家名后面常跟的地区、店铺后缀：coachaustralia.com 算 Coach 自己的网站
const SUFFIX = /^(australia|aus|au|online|store|shop)$/;

function sameName(name: string, label: string): boolean {
  if (label.length < 3 || NOT_A_NAME.has(label)) return false;
  if (name.startsWith(label)) return true; // "applestore" 对 apple.com
  return label.startsWith(name) && SUFFIX.test(label.slice(name.length)); // "coach" 对 coachaustralia.com
}

// 这家商户对得上哪些来源网站。按域名里的名字比，不按"包含"比：
// "apple" 对得上 apple.com，对不上 appleinsider.com（那是第三方网站，不是商家自己的页面）。
// 第 6a 步评测发现 Coach 对不上 coachaustralia.com，加了地区后缀
export function sitesFor(merchant: string, sources: WebSource[]): string[] {
  const name = letters(merchant);
  if (name.length < 3) return [];
  return sources
    .map((s) => s.site)
    .filter((site) =>
      site
        .split(".")
        .map(letters)
        .some((label) => sameName(name, label)),
    );
}

export function merchantKey(merchant: string): string {
  return letters(merchant) || merchant.trim();
}
