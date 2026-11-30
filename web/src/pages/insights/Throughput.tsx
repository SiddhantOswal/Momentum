import { Card } from "../../components/m";

export function Throughput() {
  return (
    <Card span={4} title="Throughput">
      <div aria-hidden="true" style={{ display: "flex", gap: 10, height: 150, alignItems: "flex-end", paddingTop: 10 }}>
        {[["M", 46], ["T", 70], ["W", 90], ["T", 120], ["F", 76], ["S", 60], ["S", 98]].map(([day, height], index) => (
          <div key={index} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
            <div style={{ width: "100%", height: height as number, border: "1.5px dashed var(--ln2)", borderRadius: "6px 4px 0 0" }} />
            <span className="lb" style={{ fontSize: 12.5 }}>{day}</span>
          </div>
        ))}
      </div>
      <div className="lb" style={{ fontSize: 13, marginTop: 12, lineHeight: 1.45 }}>Shape only. Needs a production log.</div>
    </Card>
  );
}
