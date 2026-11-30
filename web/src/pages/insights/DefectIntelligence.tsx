import { useState, type CSSProperties } from "react";
import { Card } from "../../components/m";
import { formatNumber, type Defect } from "../../lib/api";
import { DEFECT_NAME, DEFECT_ORDER } from "../home/data";
import { SectionState } from "./LotState";
import { counted, monthName } from "./months";
import type { History, PageSection } from "./page";

const chipName = (defect: Defect) => (defect === "DELAM" ? "Delam" : DEFECT_NAME[defect]);

function Shares({ history }: { history: History }) {
  const [defect, setDefect] = useState<Defect>(DEFECT_ORDER[0]);
  return (
    <>
      <div className="in-chips" role="group" aria-label="Defect shown" style={{ marginBottom: 10 }}>
        {DEFECT_ORDER.map((key) => (
          <button key={key} type="button" className="in-chip" aria-pressed={key === defect} onClick={() => setDefect(key)}>{chipName(key)}</button>
        ))}
      </div>
      <p className="mt in-caption" id="in-share-caption">Share of lots where this was the main defect, by month</p>
      <ol className="in-months" aria-label={`${DEFECT_NAME[defect]}, share of modeled lots by month`} aria-describedby="in-share-caption">
        {history.months.map(({ month, lots, mainDefect }) => {
          const { lots: matched, sharePct } = mainDefect[defect];
          return (
            <li key={month}>
              <span className="in-month">{monthName(month)}</span>
              {lots === 0 || sharePct === null
                ? <span className="in-none">No modeled lots</span>
                : (
                  <>
                    <span className="in-column" aria-hidden="true"><i style={{ "--share": `${sharePct}%` } as CSSProperties} /></span>
                    <span className="n in-share">{formatNumber(sharePct, 1)}%<span className="sr-only">, {matched} of {counted(lots, "lot", "lots")}</span></span>
                  </>
                )}
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function DefectIntelligence({ history }: { history: PageSection<History> }) {
  return (
    <Card span={8} title="Modeled defect intelligence">
      {history.status === "ready"
        ? <Shares history={history.data} />
        : <SectionState section={history} card="defect history" reading="Reading modeled history…"
          empty="No modeled lots are recorded from May to November." unavailable="Modeled history could not be read." notConfigured="Modeled history is not connected." />}
    </Card>
  );
}
