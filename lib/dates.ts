// 两个 ISO 日期（如 2026-11-26）之间相差的天数
export function daysBetween(from: string, to: string): number {
  const ms = Date.parse(to) - Date.parse(from);
  return Math.round(ms / 86_400_000);
}
