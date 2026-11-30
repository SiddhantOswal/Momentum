import { Card, Icon } from "../../components/m";
import { SectionState } from "./LotState";
import { daysToDue } from "./schedule";
import { dueDay, plantDay, type Delivery, type PageSection } from "./page";

function Steps({ delivery }: { delivery: Delivery }) {
  const { itemCode, plannedAt, approvedAt, dueDate, daysRemaining, late } = delivery;
  const steps = [
    { title: "Planned", detail: plantDay(plannedAt), done: true },
    { title: "Supervisor job card", detail: approvedAt ? `Approved ${plantDay(approvedAt)}` : "Approval pending", done: approvedAt !== null },
    { title: "Due date", detail: dueDate ? dueDay(dueDate) : "Not recorded", done: false },
    { title: "Dispatch", detail: "Not connected", done: false },
  ];
  return (
    <>
      <p className="lb" style={{ margin: "0 0 10px" }}>Latest lot {itemCode}</p>
      {daysRemaining !== null && (
        <p className={`in-due${late ? " sx bd" : ""}`}>{late && <Icon name="bad" />}{late ? `Late, ${daysToDue(daysRemaining)}` : daysToDue(daysRemaining)}</p>
      )}
      <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
        {steps.map(({ title, detail, done }) => (
          <li key={title} className={`in-tl${done ? " ok" : ""}`}>
            <i aria-hidden="true" /><div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div><div className="lb" style={{ fontSize: 13 }}>{detail}</div>
          </li>
        ))}
      </ol>
    </>
  );
}

export function DeliveryTimeline({ delivery }: { delivery: PageSection<Delivery> }) {
  return (
    <Card span={4} title="Delivery timeline">
      {delivery.status === "ready"
        ? <Steps delivery={delivery.data} />
        : <SectionState section={delivery} card="delivery timeline" startLot reading="Reading the dates…"
          empty="No planned lot yet." unavailable="The delivery dates could not be read." />}
    </Card>
  );
}
