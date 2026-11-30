import { ButtonLink, Card, Icon } from "../../components/m";
import { href } from "../../lib/routes";
import { SectionState } from "./LotState";
import { counted } from "./months";
import { daysToDue } from "./schedule";
import { dueDay, plantDay, type PageSection, type Planning, type PlanStatus } from "./page";

const STATUS_TEXT: Record<PlanStatus, string> = { draft: "Draft", approving: "Approval pending", approved: "Approved" };

/** The account's planned lots in the order the server sorted them: due date first, missing dates last. */
function Lots({ rows }: Planning) {
  return (
    <ol className="in-plans" aria-label="Planned lots by due date">
      {rows.map((row) => (
        <li key={row.jobId}>
          <span><b>{row.itemCode}</b><small>{counted(row.quantity, "box", "boxes")}, planned {plantDay(row.plannedAt)}</small></span>
          <span>
            {row.dueDate ? `Due ${dueDay(row.dueDate)}` : "Due date not recorded"}
            {row.daysRemaining !== null && (
              row.late
                ? <small className="in-late"><Icon name="bad" />Late, {daysToDue(row.daysRemaining)}</small>
                : <small>{daysToDue(row.daysRemaining)}</small>
            )}
          </span>
          <span>{STATUS_TEXT[row.status]}</span>
        </li>
      ))}
    </ol>
  );
}

export function ProductionPlanning({ planning }: { planning: PageSection<Planning> }) {
  return (
    <Card span={8} title="Production planning" className="in-planning">
      {planning.status === "ready"
        ? <Lots rows={planning.data.rows} />
        : <SectionState section={planning} card="production planning" startLot reading="Reading planned lots…"
          empty="No planned lot yet." unavailable="The planned lots could not be read." />}
      <div style={{ marginTop: "auto", paddingTop: 16 }}><ButtonLink href={href("planning")} variant="secondary">Open Planning</ButtonLink></div>
    </Card>
  );
}
