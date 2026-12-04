import { Card } from "../../components/m";
import { LotState } from "./LotState";
import { kilograms, money, type LatestLot } from "./page";

function Bar({ label, value, share, accent }: { label: string; value: string; share: number; accent?: boolean }) {
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ fontSize: 14, color: "var(--mu)", marginBottom: 6 }}>{label}</div>
      <div className="in-track">
        <div style={{ width: `${share * 100}%`, background: accent ? "var(--ac)" : "var(--bar0)" }}>
          <span className="n" style={{ color: accent ? "var(--arc-accent-ink)" : "var(--tx)" }}>{value}</span>
        </div>
      </div>
    </div>
  );
}

function Pair({ title, entered, recommended, format }: { title: string; entered: number; recommended: number; format: (value: number) => string }) {
  // Bar length only: the larger of the two fills the track.
  const largest = Math.max(entered, recommended);
  const share = (value: number) => (largest > 0 ? value / largest : 0);
  return (
    <div role="group" aria-label={title}>
      <h3 className="th" style={{ margin: 0 }}>{title}</h3>
      <Bar label="Entered plan" value={format(entered)} share={share(entered)} />
      <Bar label="Recommended plan" value={format(recommended)} share={share(recommended)} accent />
    </div>
  );
}

/** Entered against recommended scrap and scrap cost for the latest planned lot. */
export function LotCompare({ lot }: { lot: LatestLot }) {
  if (lot.status !== "ready") {
    return <Card title="Latest lot, predicted comparison" span={8}><LotState lot={lot} card="predicted comparison" /></Card>;
  }
  const { itemCode, baseline, recommended } = lot.data;
  return (
    <Card title={`Latest lot ${itemCode}, predicted comparison`} span={8}>
      <div className="in-cmp">
        <Pair title="Predicted scrap" entered={baseline.risk.scrapKg} recommended={recommended.risk.scrapKg} format={kilograms} />
        <Pair title="Predicted scrap cost" entered={baseline.risk.scrapCost} recommended={recommended.risk.scrapCost}
          format={(value) => money(value, recommended.risk.currency)} />
      </div>
      <div className="lb" style={{ marginTop: 14, fontSize: 13.5 }}>Predicted for one lot before production.</div>
    </Card>
  );
}
