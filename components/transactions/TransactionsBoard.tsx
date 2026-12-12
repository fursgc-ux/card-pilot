"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ReconcileReminder } from "@/lib/statement/remind";
import type { CampaignProgress, TransactionRecord } from "@/lib/types";
import ManualEntryForm, { type ManualValues } from "./ManualEntryForm";
import ProgressCard from "./ProgressCard";
import ReconcileReminders from "./ReconcileReminders";
import TransactionList from "./TransactionList";
import SectionTitle from "@/components/SectionTitle";

interface Props {
  myCardIds: string[];
  today: string; // 手动补录默认记在这天
}

// 交易和活动进度一起从 /api/transactions 读：进度是从交易算出来的（M4 第 4 小步），选了卡、补录了一笔，两边一起更新。
// progressToday：进度卡片按哪天算"还剩几天"（示例数据用示例的日期）
type Loaded = {
  transactions: TransactionRecord[];
  progress: CampaignProgress[];
  progressToday: string;
  demo: boolean;
  reminders?: ReconcileReminder[]; // 该核对账单的提醒（M5 第 6 小步）
};

async function fetchTransactions(): Promise<Loaded> {
  const res = await fetch("/api/transactions", { cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as Loaded;
}

async function post(
  url: string,
  body: unknown,
  method: "POST" | "DELETE" = "POST",
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "POST" ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    return res.ok ? null : (data.error ?? "没保存上，再试一次");
  } catch {
    return "连不上服务器，再试一次";
  }
}

// 交易页：上面是已报名活动的进度（横向滑动），下面是交易记录。
// 交易记录从 /api/transactions 读（M4 第 2 小步）：快捷指令自动记的、手动补录的；一条都没有时显示示例
export default function TransactionsBoard({ myCardIds, today }: Props) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0); // 改了数据就加一，重新读一次
  // 只看参加着的活动；没报名的在卡包页处理，这里不展示
  const enrolled = (loaded?.progress ?? []).filter((item) => item.enrolled);

  useEffect(() => {
    let alive = true;
    fetchTransactions()
      .then((data) => alive && (setLoaded(data), setLoadError(false)))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [version]);

  async function addManual(values: ManualValues) {
    const error = await post("/api/transactions", values);
    if (!error) {
      setAdding(false);
      setVersion((v) => v + 1);
    }
    return error;
  }

  async function chooseCard(id: string, cardId: string) {
    const error = await post(
      `/api/transactions/${encodeURIComponent(id)}/card`,
      { cardId },
    );
    if (!error) setVersion((v) => v + 1);
    return error;
  }

  // 待匹配的那笔：是真的就选卡确认，记错了就删掉（第 5 小步）
  async function confirmClaim(id: string, cardId: string) {
    const error = await post(
      `/api/transactions/${encodeURIComponent(id)}/confirm`,
      { cardId },
    );
    if (!error) setVersion((v) => v + 1);
    return error;
  }

  async function deleteClaim(id: string) {
    const error = await post(
      `/api/transactions/${encodeURIComponent(id)}`,
      null,
      "DELETE",
    );
    if (!error) setVersion((v) => v + 1);
    return error;
  }

  return (
    <>
      <ReconcileReminders items={loaded?.reminders ?? []} />

      <section>
        <SectionTitle title="活动进度" count={enrolled.length} />
        {!loaded ? (
          <div className="surface px-4 py-5 text-center text-sm text-slate-400">
            {loadError ? "活动进度没读到，刷新试试" : "正在算活动进度…"}
          </div>
        ) : enrolled.length > 0 ? (
          // 横向滑动的卡片：左右贴到屏幕边缘，后面的卡露出一截，提示还能往右滑。
          // pb-3 给卡片阴影留空间，-mb-3 再把这段空间抵消掉，分区间距保持统一
          <ul className="-mx-5 -mb-3 flex snap-x snap-mandatory scroll-px-5 items-stretch gap-3 overflow-x-auto px-5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {enrolled.map((item) => (
              <ProgressCard
                key={item.id}
                item={item}
                today={loaded.progressToday}
              />
            ))}
          </ul>
        ) : (
          <Link
            href="/cards"
            className="surface block px-4 py-5 text-center text-sm text-slate-500"
          >
            还没有报名的活动，去卡包看看 ›
          </Link>
        )}
      </section>

      <section>
        <SectionTitle
          title="最近交易"
          action={
            !adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-slate-900 shadow-[0_1px_3px_rgba(15,23,42,0.08)]"
              >
                + 手动补录
              </button>
            )
          }
        />
        {adding && (
          <ManualEntryForm
            cardIds={myCardIds}
            today={today}
            onSubmit={addManual}
            onCancel={() => setAdding(false)}
          />
        )}
        {loaded?.demo && (
          <p className="mb-3 px-1 text-xs text-slate-500">
            <span className="mr-1.5 rounded-full bg-slate-200 px-1.5 py-0.5 text-[11px] text-slate-600">
              示例
            </span>
            还没有真实记录。装好快捷指令后，用 Apple Pay 付款会自动记在这里。
          </p>
        )}
        {loaded ? (
          <TransactionList
            items={loaded.transactions}
            myCardIds={myCardIds}
            onChooseCard={loaded.demo ? undefined : chooseCard}
            onConfirmClaim={loaded.demo ? undefined : confirmClaim}
            onDeleteClaim={loaded.demo ? undefined : deleteClaim}
          />
        ) : (
          <div className="surface px-4 py-5 text-center text-sm text-slate-400">
            {loadError ? "交易记录没读到，刷新试试" : "正在读取交易记录…"}
          </div>
        )}
      </section>
    </>
  );
}
