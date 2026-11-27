// 墨尔本当天的日期，ISO 格式（如 2026-11-27）
export function melbourneToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date());
}

// 应用里的"今天"。设置了 NEXT_PUBLIC_DEMO_TODAY 就固定用它：活动大多年底到期，
// 演示时把日期固定下来，过了年再演示，页面上的活动也不会全部过期。没设置就用真实日期
export function appToday(): string {
  const demo = process.env.NEXT_PUBLIC_DEMO_TODAY;
  return demo && /^\d{4}-\d{2}-\d{2}$/.test(demo) ? demo : melbourneToday();
}

// 两个 ISO 日期（如 2026-11-26）之间相差的天数
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(to) - Date.parse(from);
  return Math.round(ms / 86_400_000);
}
