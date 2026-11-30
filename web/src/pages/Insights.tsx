import { PageHeader } from "../components/m";
import { useLive } from "../lib/live";
import { lowConfidence, useModelStatus } from "./home/data";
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
import { useInsightsPage } from "./insights/page";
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

/** Insights (Insights.png). Figures come from /insights/page, /insights/attribution, the latest plan's
 * job record and /api/status; elements with no stored record show the not-connected state. */
export function Insights() {
  const { view } = useLive();
  const page = useInsightsPage(view.lots);
  const latest = page.latestPlan;
  const status = useModelStatus();

  return (
    <div className="in-page">
      {/* Ask Insights sits beside the description: the design's low-confidence notice covers the
          header's right side, where an action would otherwise go. */}
      <PageHeader title="Insights" sub={
        <>Quality, impact and next steps.{" "}
          <button type="button" className="lk in-ask" onClick={openArc}>Ask Insights</button></>
      } />
      <LowConfidenceNotice status={status} />
      <div className="g">
        <LotTiles lot={latest} />
        <LotCompare lot={latest} />
        <SettingsCard lot={latest} />
        <ModelFit status={status} lowConfidence={lowConfidence(status) ?? new Set()} />
        <Attribution lot={latest} />
        <section className="cd c4" aria-labelledby="in-read-attr" style={{ display: "flex", flexDirection: "column" }}>
          <div className="ct"><h2 className="t" id="in-read-attr" style={{ margin: 0 }}>Reading attribution</h2></div>
          <ul className="in-read">
            <li>What the model used, not what caused it.</li>
            <li>Negative lowers modeled risk.</li>
          </ul>
        </section>
        {/* No stored record exists for the first two yet. */}
        <div className="c4" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SoftwareChecks />
          <PhotoScore />
          <ApprovedJobCard card={page.jobCard} />
        </div>
        <ConveyorScene />
        <MeasuredSavings />
        <DefectIntelligence history={page.history} />
        <DeliveryTimeline delivery={page.delivery} />
        <Throughput history={page.history} />
        <ProductionPlanning planning={page.planning} />
        {/* No source data, so the card keeps the designed empty look and shows no figure. */}
        <div className="c12" style={{ paddingTop: 8 }}>
          <h2 className="t" style={{ margin: 0 }}>Not connected yet</h2>
          <div className="lb" style={{ fontSize: 14, marginTop: 2 }}>Sketches only. They need plant data.</div>
        </div>
        <Capacity />
      </div>
    </div>
  );
}
