import { Button, ButtonLink } from "../../components/m";
import { href } from "../../lib/routes";
import type { LatestLot } from "./page";

/** What a latest-lot card says when it has no plan to show. `card` names its controls apart. */
export function LotState({ lot, card }: { lot: Exclude<LatestLot, { status: "ready" }>; card: string }) {
  if (lot.status === "reading") return <p className="lb in-state">Reading the lot…</p>;
  return (
    <div className="in-state">
      <p className="lb">{lot.status === "empty" ? "No planned lot yet." : "The lot could not be read."}</p>
      {lot.status === "empty"
        ? <ButtonLink href={href("new-lot/order")} variant="secondary" small>Start a lot<span className="sr-only">, from {card}</span></ButtonLink>
        : <Button variant="secondary" small onClick={lot.retry} aria-label={`Retry, ${card}`}>Retry</Button>}
    </div>
  );
}
