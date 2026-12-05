// 快捷指令传来的卡名 → 卡库里的哪张卡。
// 钱包里的卡名由银行定（也可能带尾号），各家写法不一样，所以按"是哪家银行"来认：
// 用户的卡里这家银行只有一张，就是它；有几张，再看卡名里有没有产品名（"畅享""卓隽"）；还分不出就交回认不出，
// 让用户在交易页选一次（以后记住这个卡名对应哪张卡）。

import type { CardRecord } from "../card-schema";

// 各家银行在钱包卡名里可能出现的写法
const BANK_WORDS: Record<string, RegExp> = {
  工商银行: /工商|工行|ICBC|Industrial and Commercial/i,
  建设银行: /建设|建行|龙卡|CCB\b|China Construction/i,
  中国银行: /中国银行|中银|中行|长城|\bBOC\b|Bank of China/i,
  农业银行: /农业|农行|\bABC\b|Agricultural Bank/i,
  招商银行: /招商|招行|\bCMB\b|China Merchants/i,
};

const squash = (text: string) =>
  text.toLowerCase().replace(/[\s()（）·.-]/g, "");

// 卡名里能用来区分同一家银行几张卡的词：卡库里的卡名去掉"信用卡""卡"这类通用字
function productWords(card: CardRecord): string[] {
  return card.name
    .split(/[\s（）()]+/)
    .map((w) => w.replace(/信用卡|卡$/g, ""))
    .filter((w) => w.length >= 2);
}

export function matchCard(
  label: string,
  userCards: CardRecord[],
  remembered: Record<string, string> = {}, // 用户以前选过的：卡名 → 卡 id
): string | null {
  const known = remembered[squash(label)];
  if (known && userCards.some((c) => c.id === known)) return known;

  const sameBank = userCards.filter((c) => BANK_WORDS[c.bank]?.test(label));
  if (sameBank.length === 1) return sameBank[0].id;
  const candidates = sameBank.length ? sameBank : userCards;
  const byProduct = candidates.filter((c) =>
    productWords(c).some((w) => squash(label).includes(squash(w))),
  );
  return byProduct.length === 1 ? byProduct[0].id : null;
}

export const labelKey = squash;
