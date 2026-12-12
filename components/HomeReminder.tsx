"use client";

import { useEffect, useState } from "react";
import type { ReconcileReminder } from "@/lib/statement/remind";
import { ReminderRow } from "./transactions/ReconcileReminders";

// 首页那一条提醒（M5 第 6 小步，项目主人定）：有该核对账单的卡，就显示最要紧的那一条；没有就什么都不显示。
// 页面先出来，提醒随后从 /api/reminders 读，读不到也不影响首页
export default function HomeReminder() {
  const [first, setFirst] = useState<ReconcileReminder | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/reminders", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : { reminders: [] }))
      .then((data: { reminders?: ReconcileReminder[] }) => {
        if (alive) setFirst(data.reminders?.[0] ?? null);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!first) return null;
  return (
    <div className="surface px-4">
      <ReminderRow item={first} />
    </div>
  );
}
