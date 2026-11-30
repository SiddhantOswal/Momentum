import { Button, ButtonLink } from "../../components/m";
import { href } from "../../lib/routes";
import type { PageSection } from "./page";

type Pending = Exclude<PageSection<unknown>, { status: "ready" }>;

/** What a card says when its section has nothing to show. `card` names its controls apart. */
export function SectionState({ section, card, reading, empty, unavailable, startLot }: {
  section: Pending; card: string; reading: string; empty: string; unavailable: string; startLot?: boolean;
}) {
  if (section.status === "reading") return <p className="lb in-state">{reading}</p>;
  return (
    <div className="in-state">
      <p className="lb">{section.status === "empty" ? empty : unavailable}</p>
      {section.status === "unavailable"
        ? <Button variant="secondary" small onClick={section.retry} aria-label={`Retry, ${card}`}>Retry</Button>
        : startLot && <ButtonLink href={href("new-lot/order")} variant="secondary" small>Start a lot<span className="sr-only">, from {card}</span></ButtonLink>}
    </div>
  );
}

/** The same for a card about the latest planned lot. */
export function LotState({ lot, card }: { lot: Pending; card: string }) {
  return <SectionState section={lot} card={card} startLot
    reading="Reading the lot…" empty="No planned lot yet." unavailable="The lot could not be read." />;
}
