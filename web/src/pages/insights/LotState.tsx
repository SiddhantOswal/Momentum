import { Button, ButtonLink } from "../../components/m";
import { href } from "../../lib/routes";
import type { PageSection } from "./page";

type Pending = Exclude<PageSection<unknown>, { status: "ready" }>;

/** A Retry button leaves the page while it reads, so its card takes the focus first. */
export function retryOnCard(button: HTMLElement, retry: () => void) {
  const card = button.closest<HTMLElement>(".cd");
  if (card) {
    card.tabIndex = -1;
    card.focus();
  }
  retry();
}

/** What a card says when its section has nothing to show. `card` names its controls apart. */
export function SectionState({ section, card, reading, empty, unavailable, notConfigured, startLot }: {
  section: Pending; card: string; reading: string; empty: string; unavailable: string; notConfigured?: string; startLot?: boolean;
}) {
  if (section.status === "reading") return <p className="lb in-state">{reading}</p>;
  // A source that is not set up cannot be read by trying again.
  if (section.status === "unavailable" && section.reason === "not_configured") {
    return <div className="in-state"><p className="lb">{notConfigured ?? "Not connected."}</p></div>;
  }
  return (
    <div className="in-state">
      <p className="lb">{section.status === "empty" ? empty : unavailable}</p>
      {section.status === "unavailable"
        ? <Button variant="secondary" small onClick={(event) => retryOnCard(event.currentTarget, section.retry)} aria-label={`Retry, ${card}`}>Retry</Button>
        : startLot && <ButtonLink href={href("new-lot/order")} variant="secondary" small>Start a lot<span className="sr-only">, from {card}</span></ButtonLink>}
    </div>
  );
}

/** The same for a card about the latest planned lot. */
export function LotState({ lot, card }: { lot: Pending; card: string }) {
  return <SectionState section={lot} card={card} startLot
    reading="Reading the lot…" empty="No planned lot yet." unavailable="The lot could not be read." />;
}
