// 卡面配色：首页轮播和卡包页共用同一份，同一张卡在哪个页面都长一样。
// 只参考真卡的颜色，用渐变自己画，不使用银行、卡组织的真实卡面和标志。

export interface CardFaceStyle {
  background: string; // 卡面背景（CSS 渐变）
  ink: string; // 卡面文字颜色
}

export const cardFaces: Record<string, CardFaceStyle> = {
  // 工行：深蓝夜空 + 一点蓝色光晕，金色文字
  "icbc-travel-visa-gold": {
    background:
      "radial-gradient(120% 90% at 85% -15%, rgba(125,211,252,0.55) 0%, rgba(37,99,235,0.25) 35%, transparent 60%), linear-gradient(160deg, #10204a 0%, #060c22 55%, #010309 100%)",
    ink: "#e9cf8f",
  },
  // 建行：蓝紫到橙的渐变
  "ccb-study-visa-platinum": {
    background:
      "radial-gradient(65% 75% at 100% 100%, rgba(125,211,252,0.95) 0%, transparent 70%), radial-gradient(60% 70% at 95% 0%, rgba(251,146,60,0.95) 0%, transparent 70%), linear-gradient(115deg, #1e3a8a 0%, #5b3aa6 45%, #d9467a 78%, #f59e0b 100%)",
    ink: "#ffffff",
  },
  // 中行：深红棕底色 + 橙色和米色的暖光
  "boc-zhuojun-visa-aud": {
    background:
      "radial-gradient(70% 80% at 85% 10%, rgba(232,140,80,0.75) 0%, transparent 65%), radial-gradient(55% 60% at 10% 100%, rgba(239,211,160,0.45) 0%, transparent 70%), linear-gradient(150deg, #5a2420 0%, #43191a 60%, #2e1112 100%)",
    ink: "#f5dfb8",
  },
  "abc-mc-global-usd": {
    background:
      "radial-gradient(80% 80% at 90% 0%, rgba(110,231,183,0.45) 0%, transparent 60%), linear-gradient(140deg, #0f5e4f 0%, #0a3b33 100%)",
    ink: "#ffffff",
  },
  // 工行环球旅行 Plus 白金卡：和金卡同一系列，换成银灰色调
  "icbc-travel-visa-platinum": {
    background:
      "radial-gradient(120% 90% at 85% -15%, rgba(226,232,240,0.55) 0%, rgba(148,163,184,0.25) 35%, transparent 60%), linear-gradient(160deg, #334155 0%, #1e293b 55%, #0f172a 100%)",
    ink: "#e2e8f0",
  },
  // 工银留学卡：浅蓝到深蓝
  "icbc-study-visa-gold": {
    background:
      "radial-gradient(80% 80% at 90% 0%, rgba(191,219,254,0.6) 0%, transparent 60%), linear-gradient(140deg, #2563eb 0%, #1e3a8a 100%)",
    ink: "#fde68a",
  },
  "icbc-study-visa-platinum": {
    background:
      "radial-gradient(80% 80% at 90% 0%, rgba(203,213,225,0.6) 0%, transparent 60%), linear-gradient(140deg, #1e40af 0%, #172554 100%)",
    ink: "#e2e8f0",
  },
  // 建行 MUSE：浅紫到玫瑰色
  "ccb-muse-visa": {
    background:
      "radial-gradient(80% 80% at 90% 0%, rgba(251,207,232,0.6) 0%, transparent 60%), linear-gradient(140deg, #a855f7 0%, #be185d 100%)",
    ink: "#ffffff",
  },
  "cmb-allcurrency-visa": {
    background:
      "radial-gradient(80% 80% at 90% 0%, rgba(254,202,202,0.45) 0%, transparent 60%), linear-gradient(140deg, #b91c1c 0%, #7f1d1d 100%)",
    ink: "#ffffff",
  },
};

// 卡库里还没配颜色的卡，用中性的深灰
export const defaultCardFace: CardFaceStyle = {
  background: "linear-gradient(140deg, #475569 0%, #1e293b 100%)",
  ink: "#ffffff",
};

export function faceOf(cardId: string): CardFaceStyle {
  return cardFaces[cardId] ?? defaultCardFace;
}
