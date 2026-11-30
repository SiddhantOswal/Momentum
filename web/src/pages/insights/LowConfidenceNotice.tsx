import { useState } from "react";
import { Icon } from "../../components/m";
import { useNotificationHistory } from "../../components/Notifications";
import type { Result } from "../../lib/api";
import { DEFECT_NAME, abstaining, lowConfidence, type StatusResponse } from "../home/data";
import "./insights.css";

/**
 * The design's warning toast, on Insights and Home: one for each model the status response
 * marks low confidence or abstain, or one saying that this could not be read.
 */
export function LowConfidenceNotice({ status }: { status?: Result<StatusResponse> }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const flagged = lowConfidence(status);
  const notices = !status ? [] : !flagged
    ? [{ id: "model-status", title: "Model status could not be read", text: "A low-confidence model may not be flagged.", dismiss: "Dismiss model status notice" }]
    : [
      ...[...flagged].map((defect) => ({ defect, state: "low confidence", text: "Supervised use only." })),
      ...abstaining(status).map((defect) => ({ defect, state: "no estimate", text: "The planner does not use it." })),
    ].map(({ defect, state, text }) => ({ id: `model-${defect}`, title: `${DEFECT_NAME[defect]} model: ${state}`, text, dismiss: `Dismiss ${DEFECT_NAME[defect]} notice` }));
  const shown = notices.filter((notice) => !dismissed.has(notice.id));
  useNotificationHistory(shown.map(({ id, title, text }) => ({ id, tone: "wn" as const, title, text })));
  if (shown.length === 0) return null;
  return (
    <div className="in-tsts" aria-live="polite">
      {shown.map(({ id, title, text, dismiss }) => (
        <div key={id} className="in-tst notice-tone wn" role="status">
          <Icon name="warn" />
          <div><b>{title}</b><span>{text}</span></div>
          <button type="button" aria-label={dismiss} onClick={() => setDismissed((set) => new Set(set).add(id))}><Icon name="close" /></button>
        </div>
      ))}
    </div>
  );
}
