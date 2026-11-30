import { ButtonLink } from "../../components/m";
import { href } from "../../lib/routes";

export function ProductionPlanning() {
  return (
    <section className="cd c4" aria-labelledby="in-planning" style={{ display: "flex", flexDirection: "column" }}>
      <div className="ct"><h2 className="t" id="in-planning" style={{ margin: 0 }}>Production planning</h2></div>
      <div style={{ fontSize: 15, lineHeight: 1.5, color: "var(--mu)" }}>Needs plant schedule data. Concept only.</div>
      <div style={{ marginTop: "auto", paddingTop: 16 }}><ButtonLink href={href("planning")} variant="secondary">Open Planning</ButtonLink></div>
    </section>
  );
}
