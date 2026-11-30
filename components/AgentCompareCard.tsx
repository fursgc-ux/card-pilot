"use client";

import { useState } from "react";
import { faceOf } from "@/data/mock/card-faces";
import type { AgentAnswer, ComparisonRow } from "@/lib/agent/types";
import { formatMoney, minorPerMajor } from "@/lib/money";
import type { AgentState } from "@/lib/types";
import CardThumb from "./cards/CardThumb";

interface Props {
  state: AgentState;
}

const byNetCost = (a: ComparisonRow, b: ComparisonRow) =>
  a.netCost.amount - b.netCost.amount;

// 改价格之后，模型原来那句解释可能对不上了，换成代码按新的排序写的一句
function repricedText(rows: ComparisonRow[]): string {
  const top = rows[0];
  if (!top) return "";
  const how = top.bestCard
    ? `（用${top.bestCard.card} ${top.bestCard.method}）`
    : "";
  return `按你填的价格重算了：${top.merchant} 到手最低，约 ${formatMoney(top.netCost)}${how}。`;
}

// 一家报价：标价和出处、最省的卡、到手成本；"价格不对？改一下"用固定流程重算
function Row({
  row,
  onRepriced,
}: {
  row: ComparisonRow;
  onRepriced: (row: ComparisonRow) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(
    String(row.price.amount / minorPerMajor(row.price.currency)),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("填一个大于 0 的价格");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/reprice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quote: row.quote, amount }),
      });
      const data = (await response.json()) as {
        row?: ComparisonRow;
        error?: string;
      };
      if (!response.ok || !data.row) throw new Error(data.error);
      onRepriced(data.row);
      setEditing(false);
    } catch (e) {
      setError((e as Error).message || "没算出来，再试一次");
    } finally {
      setBusy(false);
    }
  }

  // 没出处的价格多半是模型凭记忆写的（B30）：说清楚，数字也用浅灰，不和参与比较的抢眼
  const unsourced = !row.userPrice && row.sources.length === 0;
  const origin = row.userPrice
    ? "价格是你填的"
    : unsourced
      ? "没找到这家的网页出处，可能是凭记忆写的价格"
      : `价格来自 ${row.sources.join("、")} · 需核实`;
  const how = row.quote.channel === "线下" ? "门店付" : "网上付";

  return (
    <li className="py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">{row.merchant}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500">
            {row.product}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p
            className={`text-[15px] font-semibold tabular-nums ${unsourced ? "text-slate-400" : "text-slate-900"}`}
          >
            到手约 {formatMoney(row.netCost)}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-slate-500">
            标价 {formatMoney(row.price)}
          </p>
        </div>
      </div>

      <p className="mt-1 text-[11px] text-slate-400">{origin}</p>

      {row.bestCard && (
        <div className="mt-2.5 flex items-center gap-3">
          <CardThumb
            face={faceOf(row.bestCard.cardId)}
            network={row.bestCard.network}
          />
          <p className="min-w-0 flex-1 text-xs text-slate-600">
            {how}用 {row.bestCard.card} · {row.bestCard.method}
          </p>
          {row.bestCard.saving.amount > 0 && (
            <span className="shrink-0 text-xs font-medium tabular-nums text-emerald-700">
              省 {formatMoney(row.bestCard.saving)}
            </span>
          )}
        </div>
      )}

      {editing ? (
        <div className="mt-2.5 flex items-center gap-2">
          <input
            inputMode="decimal"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label={`${row.merchant} 的实际价格`}
            className="h-10 min-w-0 flex-1 rounded-full bg-slate-100 px-4 text-sm tabular-nums outline-none"
          />
          <button
            type="button"
            onClick={submit}
            disabled={busy}
            className="h-10 shrink-0 rounded-full bg-slate-900 px-4 text-sm text-white disabled:opacity-50"
          >
            {busy ? "在算…" : "重算"}
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="h-10 shrink-0 rounded-full bg-slate-100 px-4 text-sm text-slate-600"
          >
            取消
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="mt-2 text-xs text-slate-500 underline underline-offset-2"
        >
          价格不对？改一下
        </button>
      )}
      {error && <p className="mt-1.5 text-xs text-rose-600">{error}</p>}
    </li>
  );
}

// 联网比价这条消息：查的时候显示进度，查完显示比价卡，没查到就说一句
export default function AgentCompareCard({ state }: Props) {
  if (state.status === "running")
    return (
      <div className="surface flex items-center gap-3 p-4">
        <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-sky-500" />
        <div className="min-w-0">
          <p className="text-sm text-slate-700">{state.progress}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            联网比价大约要半分钟，上面的方案先看着
          </p>
        </div>
      </div>
    );

  if (state.status === "failed" || !state.answer)
    return (
      <p className="surface max-w-[92%] px-4 py-3 text-sm leading-relaxed text-slate-700">
        {state.reply}
      </p>
    );
  return <CompareResult answer={state.answer} />;
}

// 比价卡（第 6b 步）：各家标价（标出处、需核实）、最省的卡、到手成本；
// 没查到网页出处的价格不参与比较（B30）；外部优惠单独列、需核实。数字全部来自代码
function CompareResult({ answer }: { answer: AgentAnswer }) {
  const [rows, setRows] = useState<ComparisonRow[]>(answer.rows);
  const [unsourced, setUnsourced] = useState<ComparisonRow[]>(answer.unsourced);
  const [repriced, setRepriced] = useState(false);

  // 改了某一家的价格：替换掉原来那一行（没出处的改完也进比较），重新按到手成本排
  function replace(updated: ComparisonRow) {
    const same = (r: ComparisonRow) => r.merchant === updated.merchant;
    setRows((prev) =>
      [...prev.filter((r) => !same(r)), updated].sort(byNetCost),
    );
    setUnsourced((prev) => prev.filter((r) => !same(r)));
    setRepriced(true);
  }

  const text = repriced ? repricedText(rows) : answer.text;

  return (
    <div className="surface px-4 pt-4">
      <div className="flex items-center gap-2">
        <p className="text-[15px] font-semibold text-slate-900">联网比价</p>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
          价格需核实
        </span>
      </div>
      {text && (
        <p className="mt-2 text-sm leading-relaxed text-slate-700">{text}</p>
      )}

      {rows.length > 0 && (
        <ul className="mt-1 divide-y divide-slate-100">
          {rows.map((row) => (
            <Row key={row.merchant} row={row} onRepriced={replace} />
          ))}
        </ul>
      )}

      {unsourced.length > 0 && (
        <section className="border-t border-slate-100 py-3.5">
          <p className="text-xs text-slate-500">没查到网页出处，没参与比较：</p>
          <ul className="divide-y divide-slate-100">
            {unsourced.map((row) => (
              <Row key={row.merchant} row={row} onRepriced={replace} />
            ))}
          </ul>
        </section>
      )}

      {answer.deals.length > 0 && (
        <section className="border-t border-slate-100 py-3.5">
          <div className="flex items-center gap-2">
            <p className="text-sm font-semibold text-slate-900">外部优惠</p>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">
              需核实
            </span>
          </div>
          <ul className="mt-2.5 space-y-2.5">
            {answer.deals.map((deal) => (
              <li key={deal.title}>
                <p className="text-sm text-slate-800">{deal.title}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {deal.merchant} · {deal.detail}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="border-t border-slate-100 py-3">
        <p className="text-[11px] text-slate-400">
          {answer.fxNote} · 到手成本 = 标价换成人民币 − 刷卡省下的钱
        </p>
        {/* Google 要求：用了它的搜索，就要原样显示它给的搜索建议。
            它是一段带样式的网页，放进隔离的 iframe，链接在新标签页打开 */}
        {answer.searchSuggestionHtml && (
          <iframe
            title="Google 搜索建议"
            srcDoc={`<base target="_blank">${answer.searchSuggestionHtml}`}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            className="mt-2 h-16 w-full"
          />
        )}
      </div>
    </div>
  );
}
