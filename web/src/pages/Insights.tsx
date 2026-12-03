import { useOpenArcWith } from "../components/Frame";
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
import { PlannedRunDates } from "./insights/RunDates";
import { SettingsCard } from "./insights/SettingsCard";
import { SoftwareChecks } from "./insights/SoftwareChecks";
import { Throughput } from "./insights/Throughput";
import "./insights/insights.css";

/** Insights (Insights.png). Figures come from /insights/page, /insights/run-dates, /insights/attribution, the latest plan's
 * job record and /api/status; elements with no stored record show the not-connected state. */
export function Insights() {
  const { view } = useLive();
  const page = useInsightsPage(view);
  const latest = page.latestPlan;
  const status = useModelStatus();
  // Questions about these figures go to Arc; the page has no chat of its own.
  const openArcWith = useOpenArcWith();

  return (
    <div className="in-page">
      {/* Ask Insights sits beside the description: the design's low-confidence notice covers the
          header's right side, where an action would otherwise go. */}
      <PageHeader title="Insights" sub={
        <>Quality, impact and next steps.{" "}
          <button type="button" className="lk in-ask" onClick={() => openArcWith("summarize_insights", "Ask Insights")}>Ask Insights</button></>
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
        <div className="c4" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <SoftwareChecks checks={page.softwareChecks} />
          <PhotoScore score={page.photoAccuracy} />
          <ApprovedJobCard card={page.jobCard} />
        </div>
        <ConveyorScene />
        <MeasuredSavings />
        <DefectIntelligence history={page.history} />
        <DeliveryTimeline delivery={page.delivery} />
        <Throughput history={page.history} />
        <ProductionPlanning planning={page.planning} />
        <PlannedRunDates runDates={page.runDates} />
        {/* No source data, so the card keeps the designed empty look and shows no figure. */}
        <div className="c12" style={{ paddingTop: 8 }}>
          <h2 className="t" style={{ margin: 0 }}>Not connected yet</h2>
          <div className="lb" style={{ fontSize: 14, marginTop: 2 }}>A sketch only. It needs plant data.</div>
        </div>
        <Capacity />
      </div>
    </div>
  );
}
