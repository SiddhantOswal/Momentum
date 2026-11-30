import { Card } from "../../components/m";

export function DeliveryTimeline() {
  return (
    <Card span={4} title="Delivery timeline">
      <ol style={{ listStyle: "none", margin: "6px 0 0", padding: 0 }}>
        {[
          ["Scheduled dispatch", "Needs a dispatch feed, not connected", false],
        ].map(([title, sub, done]) => (
          <li key={title as string} className={`in-tl${done ? " ok" : ""}`}><i aria-hidden="true" /><div style={{ fontSize: 15, fontWeight: 600 }}>{title}</div><div className="lb" style={{ fontSize: 13 }}>{sub}</div></li>
        ))}
      </ol>
    </Card>
  );
}
