import { Card } from "../../components/m";
import type { Defect } from "../../lib/api";
import { DEFECT_NAME, DEFECT_ORDER } from "../home/data";

const MONTHS = ["May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov"];

export function DefectIntelligence() {
  return (
    <Card span={8} title="Defect intelligence">
      <div className="in-chips" style={{ marginBottom: 10 }}>
        {DEFECT_ORDER.map((defect, index) => (
          <span key={defect} className="in-chip" aria-disabled="true" style={index === 0 ? { borderColor: "var(--tx)", color: "var(--inv)", background: "var(--tx)" } : undefined}>
            {defect === "DELAM" ? "Delam" : DEFECT_NAME[defect as Defect]}
          </span>
        ))}
        <span className="mt" style={{ marginLeft: "auto" }}>Share of lots with the defect, by month</span>
      </div>
      <svg viewBox="0 0 726 256" width="100%" style={{ display: "block" }} role="img" aria-label="No lot history connected yet. The trend appears when real lot outcomes are recorded.">
        {[20, 80, 140, 200].map((y) => <line key={y} x1="0" y1={y} x2="726" y2={y} stroke="var(--ln)" strokeDasharray="3 5" />)}
        <line x1="0" y1="230" x2="726" y2="230" stroke="var(--ln2)" />
        {MONTHS.map((month, index) => <text key={month} x={40 + index * 108} y="246" fontFamily="'Inter',sans-serif" fontSize="12" fill="var(--dim)" textAnchor="middle">{month}</text>)}
        <rect x="143" y="86" width="440" height="76" rx="8" fill="var(--bg)" stroke="var(--ln2)" strokeDasharray="4 4" />
        <text x="363" y="118" textAnchor="middle" fontFamily="'Inter Tight','Inter',sans-serif" fontSize="17" fontWeight="600" fill="var(--tx)">No lot history connected yet</text>
        <text x="363" y="142" textAnchor="middle" fontFamily="'Inter',sans-serif" fontSize="13" fill="var(--mu)">The trend appears when real lot outcomes are recorded.</text>
      </svg>
    </Card>
  );
}
