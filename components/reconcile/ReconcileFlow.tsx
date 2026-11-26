"use client";

import { useEffect, useRef, useState } from "react";
import { defaultDecisions, outcomeLines } from "@/lib/reconcile";
import type { ReconcileReport } from "@/lib/types";
import AnalyzingStep from "./AnalyzingStep";
import DoneStep from "./DoneStep";
import ReportStep from "./ReportStep";
import UploadStep from "./UploadStep";

interface Props {
  report: ReconcileReport; // Mock 阶段：不管上传什么，都返回这份示例报告
  myCardIds: string[]; // 截图指引里按卡切换用
}

type Stage = "upload" | "analyzing" | "report" | "done";

// Mock 阶段模拟每个识别环节的耗时
const STEP_MS = 700;

// 核对页的四个阶段：上传 → 识别匹配 → 看报告并确认 → 完成
export default function ReconcileFlow({ report, myCardIds }: Props) {
  const [stage, setStage] = useState<Stage>("upload");
  const [sourceLabel, setSourceLabel] = useState("");
  const [step, setStep] = useState(0);
  const [decisions, setDecisions] = useState(() => defaultDecisions(report));
  const timers = useRef<number[]>([]);

  // 离开页面时清掉还没触发的定时器
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((id) => window.clearTimeout(id));
  }, []);

  function start(label: string) {
    setSourceLabel(label);
    setStep(0);
    setStage("analyzing");
    timers.current.push(
      window.setTimeout(() => setStep(1), STEP_MS),
      window.setTimeout(() => setStep(2), STEP_MS * 2),
      window.setTimeout(() => setStage("report"), STEP_MS * 3),
    );
  }

  function restart() {
    setDecisions(defaultDecisions(report));
    setStage("upload");
  }

  if (stage === "upload") {
    return <UploadStep onStart={start} cardIds={myCardIds} defaultCardId={report.cardId} />;
  }
  if (stage === "analyzing") return <AnalyzingStep sourceLabel={sourceLabel} step={step} />;
  if (stage === "report") {
    return (
      <ReportStep
        report={report}
        decisions={decisions}
        onDecide={(itemId, decision) => setDecisions((prev) => ({ ...prev, [itemId]: decision }))}
        onConfirm={() => setStage("done")}
        onRestart={restart}
      />
    );
  }
  return (
    <DoneStep lines={outcomeLines(report, decisions)} fieldCount={report.items.length} onRestart={restart} />
  );
}
