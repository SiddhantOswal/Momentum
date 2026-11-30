import { Card } from "../../components/m";
import { formatNumber } from "../../lib/api";
import { SectionState } from "./LotState";
import { counted } from "./months";
import { plantDay, type JobCardFigures, type PageSection } from "./page";

/** Page count and size of the stored PDF for the latest approved plan. */
export function ApprovedJobCard({ card }: { card: PageSection<JobCardFigures> }) {
  return (
    <Card title="Approved job card">
      {card.status === "ready"
        ? (
          <>
            <div className="n in-figure">{counted(card.data.pages, "page", "pages")}</div>
            <div style={{ fontSize: 15 }}>{formatNumber(card.data.bytes)} bytes</div>
            <p className="lb in-note">Stored PDF for lot {card.data.itemCode}, approved {plantDay(card.data.approvedAt)}.</p>
          </>
        )
        : <SectionState section={card} card="job card" reading="Reading the job card…" empty="No approved job card yet."
          unavailable={card.status === "unavailable" && card.reason === "not_configured"
            ? "Job card storage is not connected." : "The job card PDF could not be read."} />}
    </Card>
  );
}
