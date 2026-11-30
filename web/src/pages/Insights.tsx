import { PageHeader } from "../components/m";
import { useLive } from "../lib/live";
import { useResource } from "../lib/useApp";
import { lowConfidence, type StatusResponse } from "./home/data";
import { Attribution } from "./insights/Attribution";
import { LotCompare } from "./insights/LotCompare";
import { LotTiles } from "./insights/LotTiles";
import { ModelFit } from "./insights/ModelFit";
import { ApprovedJobCard } from "./insights/ApprovedJobCard";
import { Capacity } from "./insights/Capacity";
import { ConveyorScene } from "./insights/ConveyorScene";
import { DefectIntelligence } from "./insights/DefectIntelligence";
import { DeliveryTimeline } from "./insights/DeliveryTimeline";
import { LowConfidenceNotice } from "./insights/LowConfidenceNotice";
import { MeasuredSavings } from "./insights/MeasuredSavings";
import { PhotoScore } from "./insights/PhotoScore";
import { useLatestLot } from "./insights/page";
import { ProductionPlanning } from "./insights/ProductionPlanning";
import { SettingsCard } from "./insights/SettingsCard";
import { SoftwareChecks } from "./insights/SoftwareChecks";
import { Throughput } from "./insights/Throughput";
import "./insights/insights.css";

// Questions about these figures go to Arc, which answers from the same routes; the page has no
// chat of its own. The frame owns the launcher, so the page presses it.
function openArc() {
  document.querySelector<HTMLButtonElement>('button[aria-controls="arc-panel"][aria-expanded="false"]')?.click();
}

/** Insights (Insights.png). Figures come from /insights/page, the latest plan's job record,
 * /api/status, /api/lots and, on request, /risk/explanation; elements with no stored record show the not-connected state. */
export function Insights() {
  const { view } = useLive();
  const latest = useLatestLot(view.lots);
  const status = useResource<StatusResponse>("/api/status");
  const flagged = lowConfidence(view.lots);

  return (
    <div className="in-page">
      {/* Ask Insights sits beside the description: the design's low-confidence notice covers the
          header's right side, where an action would otherwise go. */}
      <PageHeader title="Insights" sub={
        <>Quality, impact and next steps.{" "}
          <button type="button" className="lk in-ask" onClick={openArc}>Ask Insights</button></>
      } />
      <LowConfidenceNotice defects={flagged} />
      <div className="g">
        <LotTiles lot={latest} />
        <LotCompare lot={latest} />
        <SettingsCard lot={latest} />
        <ModelFit status={status.result} lowConfidence={flagged} />
        <Attribution lots={view.lots} />
        <section className="cd c4" aria-labelledby="in-read-attr" style={{ display: "flex", flexDirection: "column" }}>
          <div className="ct"><h2 className="t" id="in-read-attr" style={{ margin: 0 }}>Reading attribution</h2></div>
          <ul className="in-read">
            <li>What the model used, not what caused it.</li>
            <li>Negative lowers modeled risk.</li>
          </ul>
        </section>
        {/* U3 to U5: no stored record exists for these three yet. */}
        <div className="c4" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SoftwareChecks />
          <PhotoScore />
          <ApprovedJobCard />
        </div>
        <ConveyorScene />
        <MeasuredSavings />
        {/* U6: no source data, so each card keeps the designed empty look and shows no figure. */}
        <div className="c12" style={{ paddingTop: 8 }}>
          <h2 className="t" style={{ margin: 0 }}>Not connected yet</h2>
          <div className="lb" style={{ fontSize: 14, marginTop: 2 }}>Sketches only. They need plant data.</div>
        </div>
        <DefectIntelligence />
        <DeliveryTimeline />
        <Throughput />
        <Capacity />
        <ProductionPlanning />
      </div>
    </div>
  );
}
