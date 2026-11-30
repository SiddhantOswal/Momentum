import { tradeOffLine } from "../../components/arc/LotScreens";
import { Button, Icon } from "../../components/m";
import type { JobRecord } from "../../lib/arc";
import { useResource } from "../../lib/useApp";
import { leverChange, leverLabel } from "../home/data";
import { LotState, retryOnCard } from "./LotState";
import type { LatestLot } from "./page";

const WORDS = ["No", "One", "Two", "Three"];

/** The defect rates are not in the page response, so they are read from the same plan's job record. */
function TradeOff({ jobId }: { jobId: string }) {
  const { loading, result, reload } = useResource<JobRecord>(`/jobs/${encodeURIComponent(jobId)}`);
  if (loading) return <p className="lb in-trade">Reading the trade-off…</p>;
  const job = result?.ok && result.data.jobSheet.jobId === jobId ? result.data.jobSheet : undefined;
  if (!job) {
    return (
      <div className="in-trade">
        <p className="lb">The trade-off could not be read.</p>
        <Button variant="secondary" small onClick={(event) => retryOnCard(event.currentTarget, reload)} aria-label="Retry, trade-off">Retry</Button>
      </div>
    );
  }
  const line = tradeOffLine(job);
  if (!line) return <p className="lb in-trade">No modeled defect rate rises.</p>;
  return <p className="in-trade warn"><Icon name="warn" /><span>Modeled estimate. {line}</span></p>;
}

/** The kraft card: the setting changes of the latest planned lot and what they trade away. */
export function SettingsCard({ lot }: { lot: LatestLot }) {
  const changes = lot.status === "ready" ? lot.data.changes : undefined;
  const title = changes ? `${WORDS[changes.length]} ${changes.length === 1 ? "setting" : "settings"} changed` : "Settings changed";
  return (
    <section className="cd kr c4" aria-labelledby="in-settings-title">
      <div className="ct"><h2 className="t" id="in-settings-title" style={{ margin: 0 }}>{title}</h2></div>
      {lot.status !== "ready" ? <LotState lot={lot} card="settings" /> : lot.data.changes.length === 0
        ? <p style={{ margin: 0, fontSize: 15 }}>The entered settings are kept.</p>
        : (
          <>
            <div style={{ fontSize: 15 }}>
              {lot.data.changes.map((change) => (
                <div key={change.lever} className="kv" style={{ padding: "6px 0" }}><span>{leverLabel(change.lever)}</span><b className="n">{leverChange(change)}</b></div>
              ))}
            </div>
            <TradeOff key={lot.data.jobId} jobId={lot.data.jobId} />
          </>
        )}
    </section>
  );
}
