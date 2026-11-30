import { Card, NotConnected } from "../../components/m";
import { SectionState } from "./LotState";
import { counted } from "./months";
import { plantDay, type PageSection, type PhotoAccuracyFigures } from "./page";

/** The run over the ten approved photos recorded for the released commit (config/photo-accuracy.json). */
export function PhotoScore({ score }: { score: PageSection<PhotoAccuracyFigures> }) {
  if (score.status === "unavailable" && score.reason === "not_connected") {
    return <NotConnected title="Photo diagnosis" missing="No run over the ten approved photos is recorded for this release, so no match count is shown." />;
  }
  return (
    <Card title="Photo diagnosis">
      {score.status === "ready"
        ? (
          <>
            <div className="n in-figure">{score.data.matched} of {score.data.total}</div>
            <div style={{ fontSize: 15 }}>labels matched on the approved photos</div>
            {score.data.failed > 0 && (
              <div style={{ fontSize: 15 }}>{counted(score.data.failed, "call", "calls")} returned no result</div>
            )}
            <p className="lb in-note">Run {plantDay(score.data.ranAt)} with {score.data.model}. Ten photos are too few to call it accurate.</p>
          </>
        )
        : <SectionState section={score} card="photo diagnosis" reading="Reading the photo run…"
          empty="No photo run is recorded." unavailable="The photo run could not be read." />}
    </Card>
  );
}
