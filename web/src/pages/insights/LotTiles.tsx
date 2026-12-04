import type { ReactNode } from "react";
import { formatNumber } from "../../lib/api";
import { LEVERS } from "../../lib/session";
import { LotState } from "./LotState";
import { kilograms, money, type LatestLot, type LatestPlan } from "./page";

type Figure = { value: string; unit?: string; sub: ReactNode; good?: boolean };

function plannedLot(plan: LatestPlan): Figure {
  return { value: formatNumber(plan.quantity), unit: "boxes", sub: `${plan.itemCode}, order ${plan.orderId}` };
}

function predictedScrap({ baseline, recommended }: LatestPlan): Figure {
  const before = baseline.risk.scrapKg;
  const after = recommended.risk.scrapKg;
  // Compared as printed, so two figures that read the same are never called a change.
  const same = kilograms(before) === kilograms(after);
  return {
    value: formatNumber(after, 1), unit: "kg", good: !same && after < before,
    sub: same ? "Same as the entered plan" : `${after < before ? "Down" : "Up"} from ${kilograms(before)}`,
  };
}

function advisedSaving({ savings }: LatestPlan): Figure {
  return {
    value: money(savings.amount, savings.currency), good: savings.amount > 0,
    sub: savings.amount < 0 ? "Higher predicted cost than the entered plan" : "Predicted before production",
  };
}

function changedSettings({ changes }: LatestPlan): Figure {
  return {
    value: String(changes.length), unit: `of ${LEVERS.length}`,
    sub: changes.length ? "Inside the allowed limit" : "The entered settings are kept",
  };
}

const TILES = [
  { title: "Planned lot", figure: plannedLot },
  { title: "Predicted scrap", figure: predictedScrap },
  { title: "Advised saving", figure: advisedSaving },
  { title: "Changed settings", figure: changedSettings },
];

/** The four figures of the latest planned lot, as stored with its plan. */
export function LotTiles({ lot }: { lot: LatestLot }) {
  return (
    <>
      {TILES.map(({ title, figure }) => {
        const shown = lot.status === "ready" ? figure(lot.data) : undefined;
        return (
          <section key={title} className="cd c3 in-kpi" aria-label={title}>
            <h2 className="th" style={{ margin: 0 }}>{title}</h2>
            {lot.status === "ready"
              ? (
                <>
                  <div className="n" style={shown!.good ? { color: "var(--ok)" } : undefined}>{shown!.value}{shown!.unit && <small>{shown!.unit}</small>}</div>
                  <div className="lb">{shown!.sub}</div>
                </>
              )
              : <LotState lot={lot} card={title.toLowerCase()} />}
          </section>
        );
      })}
    </>
  );
}
