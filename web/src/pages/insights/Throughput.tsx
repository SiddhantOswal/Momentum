import { Card } from "../../components/m";
import { SectionState } from "./LotState";
import { counted, monthName } from "./months";
import type { History, PageSection } from "./page";

function Boxes({ history }: { history: History }) {
  const most = Math.max(1, ...history.months.map((month) => month.boxes));
  return (
    <ol className="in-volume" aria-label="Boxes and lots by month">
      {history.months.map(({ month, lots, boxes }) => (
        <li key={month}>
          <span className="in-month">{monthName(month)}</span>
          {lots === 0
            ? <span className="in-none">No lots</span>
            : (
              <>
                <span className="in-bar" aria-hidden="true"><i style={{ width: `${(boxes / most) * 100}%` }} /></span>
                <span className="in-count"><b className="n">{counted(boxes, "box", "boxes")}</b>{counted(lots, "lot", "lots")}</span>
              </>
            )}
        </li>
      ))}
    </ol>
  );
}

export function Throughput({ history }: { history: PageSection<History> }) {
  return (
    <Card span={4} title="Throughput">
      {history.status === "ready"
        ? <Boxes history={history.data} />
        : <SectionState section={history} card="throughput" reading="Reading the lot history…"
          empty="The lot history has no lots from May to November." unavailable="The lot history could not be read." notConfigured="The lot history is not connected." />}
    </Card>
  );
}
