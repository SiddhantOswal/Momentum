import { Card } from "../../components/m";

export function Capacity() {
  return (
    <Card span={4} title="Capacity">
      {["Machine availability", "Operator capacity", "Production schedule"].map((name) => (
        <div key={name} style={{ marginTop: 14 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span style={{ fontWeight: 600 }}>{name}</span><span className="lb">No feed</span></div>
          <div className="ncbar" aria-hidden="true" />
        </div>
      ))}
      <div className="lb" style={{ fontSize: 13, marginTop: 14, lineHeight: 1.45 }}>No machine or workforce data is read today.</div>
    </Card>
  );
}
