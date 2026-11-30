import { useEffect, useState } from "react";
import { Button, Card, Icon, IdleMark, PageHeader } from "../components/m";
import { DEFECT_NAME } from "./home/data";
import { href } from "../lib/routes";
import "./explorer/explorer.css";
import { leverLabel, leverValue, STAGES, useCurrentPlan, useModelScores, type ModelScore, type PlanState, type PlanView, type StageId } from "./explorer/plan";
import { StageMap } from "./explorer/StageMap";

const HISTORY_DEFECTS = ["Warp", "Delamination", "Strength", "Print", "Crack"];

// Opens on the stage with the most changes in the plan, as the design opens on Glue.
function busiestStage(plan: PlanView): StageId {
  const counts = STAGES.map((stage) => plan.changes.filter((change) => stage.levers.includes(change.lever)).length);
  const most = Math.max(...counts);
  return most > 0 ? STAGES[counts.indexOf(most)].id : 1;
}

export function PlantExplorer() {
  const plan = useCurrentPlan();
  const [selected, setSelected] = useState<StageId>(1);
  const view = plan.kind === "plan" ? plan.plan : undefined;
  useEffect(() => { if (view) setSelected(busiestStage(view)); }, [view]);

  return (
    <>
      <PageHeader title="Plant Explorer" />
      <div className="g">
        <StageMap plan={view} selected={selected} onSelect={setSelected} />
        <div className="c4 pe-side">
          <StageCard plan={plan} stage={selected} />
          <Card className="pe-history" title={<label htmlFor="pe-history-defect">Historical evidence</label>} meta={
              <select id="pe-history-defect" defaultValue="">
                <option value="" disabled>Choose a defect</option>
                {HISTORY_DEFECTS.map((name) => <option key={name}>{name}</option>)}
              </select>
          }>
            <a className="lk" href={href("insights")}>Open Insights</a>
          </Card>
          <ModelWatch />
        </div>
      </div>
    </>
  );
}

function StageCard({ plan, stage }: { plan: PlanState; stage: StageId }) {
  const { name, levers } = STAGES.find((s) => s.id === stage)!;
  const view = plan.kind === "plan" ? plan.plan : undefined;
  const firstChange = view?.changes.find((change) => levers.includes(change.lever));
  const compareLabel = firstChange ? `Compare ${leverValue(firstChange.lever, firstChange.from)} and ${leverValue(firstChange.lever, firstChange.to)}` : "Compare settings";
  // A floor record lists only the changed settings, so unchanged ones have no value to show.
  const rows = view ? levers.flatMap((lever) => {
    const change = view.changes.find((c) => c.lever === lever);
    if (change) return [{ lever, sub: `was ${leverValue(lever, change.from)}`, value: leverValue(lever, change.to) }];
    return view.levers ? [{ lever, sub: "No change", value: leverValue(lever, view.levers[lever]) }] : [];
  }) : [];

  return (
    <section className="cd kr" id="pe-stage-panel" role="tabpanel" aria-labelledby={`pe-tab-${stage}`}>
      <div className="ct"><h2 className="t">{name}, stage {stage}</h2></div>
      {plan.kind === "loading" && <p className="pe-msg" role="status">Reading the current lot.</p>}
      {plan.kind === "error" && <p className="pe-msg" role="alert">The current lot could not be read. {plan.message}</p>}
      {plan.kind === "none" && (
        <p className="pe-msg">No lot is planned yet, so there are no settings to show. Plan one in <a className="lk" href={href("new-lot/order")}>New Lot</a>.</p>
      )}
      {view && rows.length === 0 && <p className="pe-msg">{levers.length === 0 ? "The plan has no setting at this stage." : "The plan changes nothing at this stage."}</p>}
      {rows.map(({ lever, sub, value }) => (
        <div key={lever} className="pe-row">
          <div><div className="k">{leverLabel(lever)}</div><div className="lb">{sub}</div></div>
          <div className="n">{value}</div>
        </div>
      ))}
      {view?.source === "floor" && (
        <p className="lb pe-note" style={{ marginTop: 0, paddingTop: 8, borderTop: "1px solid var(--ln)" }}>Newest lot on the floor view, changed settings only.</p>
      )}
      <div style={{ marginTop: 6 }}>
        {/* The compare command (ARC-M6-12) does not exist, so the control is shown but sends nothing. */}
        <Button variant="secondary" small disabled aria-describedby="pe-compare-note">{compareLabel}</Button>
        <div className="lb pe-note" id="pe-compare-note">A comparison only. Changes go through New Lot. Comparing two estimates for one lot is not built yet.</div>
      </div>
    </section>
  );
}

function ModelWatch() {
  const scores = useModelScores();
  return (
    <Card title="Model watch" className="pe-watch-card">
      {(["CRACK", "PRINT"] as const).map((defect) => <WatchRow key={defect} name={DEFECT_NAME[defect]}
        score={Array.isArray(scores) ? scores.find((entry) => entry.defect === defect) : undefined} state={scores} />)}
    </Card>
  );
}

/** One model as the status route records it: its use class decides the words and the mark. */
function WatchRow({ name, score, state }: { name: string; score?: ModelScore; state: ModelScore[] | "loading" | "error" }) {
  const use = score?.useClass;
  const figure = typeof score?.r2 === "number"
    ? `Fit score ${score.r2.toFixed(2)} on ${typeof score.sampleCount === "number" ? `${score.sampleCount} ` : ""}modeled lots`
    : "No score recorded for this model.";
  const words = state === "loading" ? "Reading the model scores."
    : state === "error" ? "The model scores could not be read."
    : use === "abstain" ? "No estimate."
    : use === "advisory" ? `Low confidence. ${figure}` : figure;
  return (
    <div className="pe-watch">
      {use === "optimizer" && <span className="sx ok"><Icon name="ok" /></span>}
      {(use === "advisory" || use === "abstain") && <span className="sx bd"><Icon name="bad" /></span>}
      {!use && <span className="sx id"><IdleMark /></span>}
      <div><b>{name}</b><div className="lb">{words}</div></div>
    </div>
  );
}
