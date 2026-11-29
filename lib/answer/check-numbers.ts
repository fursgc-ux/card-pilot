// 数字核对：模型写的解释里，每一个数字都必须能在"资料清单"里找到。
// 找不到的，说明模型自己算了、四舍五入了或者编了，这段解释就不能给用户看。
//
// 比的是数值：资料里写 A$58.00，模型写 58 也算对上；写 1,200 和 1200 一样。
// 局限：只认阿拉伯数字。"两张卡""百分之五"这类汉字数字查不到，靠提示词要求模型照抄原样。

const NUMBER = /\d[\d,]*(?:\.\d+)?/g;

export function numbersIn(text: string): string[] {
  return text.match(NUMBER) ?? [];
}

const valueOf = (raw: string) => Number(raw.replace(/,/g, ""));

export interface NumberCheck {
  ok: boolean;
  unknown: string[]; // 资料里找不到的数字
}

export function checkNumbers(answer: string, sources: string[]): NumberCheck {
  const allowed = new Set(
    sources.flatMap((source) => numbersIn(source).map(valueOf)),
  );
  // 0 不算编造：模型说"省 ¥0.00"和资料里的"刷哪张都没有返现"是同一件事（B24）
  const unknown = numbersIn(answer).filter(
    (raw) => valueOf(raw) !== 0 && !allowed.has(valueOf(raw)),
  );
  return { ok: unknown.length === 0, unknown };
}
