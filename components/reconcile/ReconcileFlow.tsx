"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toJpeg } from "@/lib/image";
import { defaultDecisions, outcomeLines } from "@/lib/reconcile";
import type { ReconcileReport } from "@/lib/types";
import AnalyzingStep from "./AnalyzingStep";
import DoneStep from "./DoneStep";
import ReportStep from "./ReportStep";
import UploadStep, { MAX_SCREENS } from "./UploadStep";

interface Props {
  sample: ReconcileReport; // "用示例账单试试"用的示例报告
  myCardIds: string[]; // 卡包里的卡：上传前从这里选
}

type Stage = "upload" | "analyzing" | "report" | "done";

// 示例账单没有真的去读，按这个节奏把三个环节依次打勾
const SAMPLE_STEP_MS = 700;

// 核对页的四个阶段：选卡上传 → 识别匹配 → 看报告并确认 → 完成。
// 真截图交给 /api/reconcile（M5 第 4 小步）：服务器读截图、和交易记录逐笔对，交回报告并存一份；
// 点"确认"后交给 /api/reconcile/apply 按存的那份改记录（第 5 小步）
export default function ReconcileFlow({ sample, myCardIds }: Props) {
  const [stage, setStage] = useState<Stage>("upload");
  // 从"该核对了"提醒点进来时网址带着 ?card=卡 id：那张卡直接选好（M5 第 6 小步）
  const preset = useSearchParams().get("card");
  const [cardId, setCardId] = useState<string | null>(() =>
    preset && myCardIds.includes(preset) ? preset : myCardIds.length === 1 ? myCardIds[0] : null,
  );
  const [report, setReport] = useState<ReconcileReport>(sample);
  const [sourceLabel, setSourceLabel] = useState("");
  const [step, setStep] = useState(0);
  const [decisions, setDecisions] = useState(() => defaultDecisions(sample));
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<string[]>([]); // 确认后改了什么（服务器交回的）
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  // 离开页面时清掉还没触发的定时器
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  const later = (ms: number, run: () => void) => timers.current.push(window.setTimeout(run, ms));

  function show(next: ReconcileReport) {
    setReport(next);
    setDecisions(defaultDecisions(next));
  }

  function runSample() {
    show(sample);
    setError(null);
    setSourceLabel("示例账单");
    setStep(0);
    setStage("analyzing");
    later(SAMPLE_STEP_MS, () => setStep(1));
    later(SAMPLE_STEP_MS * 2, () => setStep(2));
    later(SAMPLE_STEP_MS * 3, () => setStage("report"));
  }

  async function upload(files: File[]) {
    if (!cardId) return;
    if (files.length > MAX_SCREENS) {
      setError(`一次最多 ${MAX_SCREENS} 张截图，挑本月那几屏就好`);
      return;
    }
    setError(null);
    setSourceLabel(`已选 ${files.length} 张截图 · 一般 5 秒左右`);
    setStep(0); // 读截图要等模型，这一环一直转着，读完一起打勾
    setStage("analyzing");

    const form = new FormData();
    form.set("cardId", cardId);
    for (const [i, file] of files.entries()) {
      // 压成 JPEG 再传；压不了（比如浏览器不支持）就传原图，太大了服务器会说
      const jpeg = await toJpeg(file).catch(() => null);
      form.append("images", jpeg ?? file, jpeg ? `screen-${i + 1}.jpg` : file.name);
    }

    let result: { ok?: boolean; error?: string; report?: ReconcileReport } | null = null;
    try {
      const response = await fetch("/api/reconcile", { method: "POST", body: form });
      result = await response.json().catch(() => null);
    } catch {
      result = { error: "网络断了，检查一下再试" };
    }
    if (!result?.ok || !result.report) {
      setError(result?.error ?? "核对没成功，稍后再试");
      setStage("upload");
      return;
    }
    show(result.report);
    setStep(3);
    later(400, () => setStage("report"));
  }

  // 确认：真核对的报告交给服务器按存的那份改记录（M5 第 5 小步）；示例报告不改记录
  async function confirm() {
    if (!report.id) {
      setLines(outcomeLines(report, decisions));
      setStage("done");
      return;
    }
    setSaving(true);
    setSaveError(null);
    let result: { ok?: boolean; error?: string; lines?: string[] } | null = null;
    try {
      const response = await fetch("/api/reconcile/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: report.id, decisions }),
      });
      result = await response.json().catch(() => null);
    } catch {
      result = { error: "网络断了，检查一下再试" };
    }
    setSaving(false);
    if (!result?.ok) {
      setSaveError(result?.error ?? "没改成，稍后再试");
      return;
    }
    setLines(result.lines ?? []);
    setStage("done");
  }

  function restart() {
    setDecisions(defaultDecisions(report));
    setStage("upload");
  }

  if (stage === "upload") {
    return (
      <UploadStep
        cardIds={myCardIds}
        cardId={cardId}
        onPickCard={setCardId}
        onFiles={upload}
        onSample={runSample}
        error={error}
      />
    );
  }
  if (stage === "analyzing") return <AnalyzingStep sourceLabel={sourceLabel} step={step} />;
  if (stage === "report") {
    return (
      <ReportStep
        report={report}
        decisions={decisions}
        onDecide={(itemId, decision) => setDecisions((prev) => ({ ...prev, [itemId]: decision }))}
        onConfirm={confirm}
        onRestart={restart}
        saving={saving}
        error={saveError}
      />
    );
  }
  return <DoneStep lines={lines} applied={!!report.id} onRestart={restart} />;
}
