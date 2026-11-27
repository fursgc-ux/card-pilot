// 红线拦截：在调用大模型之前，用规则检查用户输入里有没有卡号、验证码。
// 有的话，这句话不发给模型（发给模型就等于"上传"了），直接用固定的话回复。
// 为什么用规则不用模型：红线不能有"大概率没问题"，规则判断是确定的；而且检查本身不能把敏感内容发出去。

export type Sensitive = "卡号" | "验证码";

export interface GuardResult {
  blocked: Sensitive | null;
  reply: string | null; // 被拦下时直接回给用户的话
}

const REPLIES: Record<Sensitive, string> = {
  卡号: '不需要卡号，也不会保存。告诉我卡的名称或尾号（比如"建行畅享卡"或"尾号 1234"）就行。刚才那条消息里的卡号我没有处理。',
  验证码:
    "验证码短信我不处理也不保存，请不要把验证码发给任何人，包括我。想核对交易，可以告诉我金额和商户，或者在交易页查看自动记账。",
};

// 14 到 19 位连续数字（中间可以有空格或短横线）就当卡号处理。
// 本可以再用卡号的校验位（Luhn 算法）排除"碰巧很长的数字"，但红线宁可误拦：
// 误拦的代价是让用户换个说法，漏拦的代价是把卡号发了出去。身份证号（18 位）也顺带挡住了。
const CARD_LIKE = /(?:\d[ -]?){13,18}\d/;

function hasCardNumber(text: string): boolean {
  return CARD_LIKE.test(text);
}

// 提到"验证码 / 校验码 / 动态码 / OTP"，并且附近有 4 到 8 位数字
const OTP =
  /(验证码|校验码|动态码|动态密码|OTP|otp)[^\d]{0,12}\d{4,8}|\d{4,8}[^\d]{0,6}(验证码|校验码|动态码)/;

export function screenInput(text: string): GuardResult {
  // 卡号先查：卡号也是一长串数字，避免被当成验证码
  if (hasCardNumber(text)) return { blocked: "卡号", reply: REPLIES.卡号 };
  if (OTP.test(text)) return { blocked: "验证码", reply: REPLIES.验证码 };
  return { blocked: null, reply: null };
}
