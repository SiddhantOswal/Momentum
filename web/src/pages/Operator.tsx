import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { ThemeSwitch } from "../components/Frame";
import { Icon, IdleMark } from "../components/m";
import { LEVERS, type LeverKey } from "../lib/session";
import type { Theme } from "../lib/useApp";
import { cardPdfPath, findReadableJob, pageParam, readJob, readLotHead, readLots, type JobRead } from "./prepflow/records";
import "./operator/operator.css";

// Labels and units as Operator-Phone writes them.
const LEVER_LABELS: Record<LeverKey, string> = {
  sfSpeedMpm: "Single-facer speed", rollTempC: "Roll temperature", gumApplication: "Gum application",
  gumViscositySec: "Gum viscosity", pastingPressure: "Pasting pressure", dryingHours: "Drying time", printSpeedSpm: "Print speed",
};
const LEVEL_WORDS: Record<string, string> = { LOW: "LOW", MED: "MEDIUM", HIGH: "HIGH" };
// Only the stations the design names; other settings read without one.
const STATIONS: Partial<Record<LeverKey, string>> = { rollTempC: "the single facer", sfSpeedMpm: "the single facer" };

const unitOf = (key: LeverKey) => {
  const lever = LEVERS.find((item) => item.key === key);
  return lever && "unit" in lever ? lever.unit : "";
};
const shown = (value: string | number) => (typeof value === "string" ? LEVEL_WORDS[value] ?? value : String(value));

const READ_FAILURES: Record<number, string> = {
  403: "This card belongs to another session, so it cannot be shown here.",
  404: "No stored card has this ID.",
};
const SEARCH_FAILURES = {
  none: "No card has been approved yet. An approved card shows here.",
  "other-sessions": "The newest approved cards belong to other sessions. Approve a card in this session to see it here.",
  failed: "The stored card could not be read.",
} as const;

// `currentJobId` is the lot head's current job, when the head could be read; it alone proves "latest".
type Load = { state: "loading" } | { state: "missing"; text: string } | { state: "ready"; job: JobRead; currentJobId?: string | null; currentApproved?: boolean };

async function withHead(job: JobRead, signal: AbortSignal): Promise<Load> {
  if (!job.revision?.lotId) return { state: "ready", job };
  const head = await readLotHead(job.revision.lotId, signal);
  if (!head.ok) return { state: "ready", job };
  return { state: "ready", job, currentJobId: head.data.lot.currentJobId, currentApproved: head.data.lot.stage === "approved" };
}

/** The job named by `?job=`, or else the newest approved lot on the floor view. */
function useOperatorJob(): Load {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      const jobId = pageParam("job");
      if (!jobId) {
        const lots = await readLots(signal);
        if (signal.aborted) return;
        if (!lots.ok) return setLoad({ state: "missing", text: "The lot list could not be read, so no card can be shown." });
        const found = await findReadableJob(lots.data.lots.filter((lot) => lot.status === "approved"), signal);
        if (signal.aborted) return;
        if (found.ok) {
          const ready = await withHead(found.job, signal);
          if (!signal.aborted) setLoad(ready);
          return;
        }
        return setLoad({ state: "missing", text: SEARCH_FAILURES[found.reason] });
      }
      const read = await readJob(jobId, signal);
      if (signal.aborted) return;
      if (!read.ok) {
        return setLoad({ state: "missing", text: READ_FAILURES[read.status ?? 0] ?? "The stored card could not be read." });
      }
      const ready = await withHead(read.data, signal);
      if (!signal.aborted) setLoad(ready);
    })();
    return () => controller.abort();
  }, []);
  return load;
}

/** Shown beside each button whose backend (ARC-M6-13) does not exist yet: the button sends nothing. */
function NotConnectedNote({ id, text }: { id: string; text: string }) {
  return <p className="op-nc" id={id} role="status">{text}</p>;
}

const NOTES: [string, string][] = [
  ["One task at a time", "Next check first, then every value with its unit."],
  ["Same revision as the supervisor", "A replaced card is marked as replaced."],
  ["Received, used, measured are different records", "Missing reads Not recorded, never zero."],
  ["An instruction for people", "Momentum does not send commands to a machine."],
];
const RECORDS = ["Card received", "Settings used", "Quality measured"];
const MISMATCH_KINDS = ["A setting value", "The lot or board", "A unit", "Machine cannot reach value"];

function CardView({ job, currentJobId, currentApproved, onReport }: {
  job: JobRead; currentJobId?: string | null; currentApproved?: boolean; onReport: () => void;
}) {
  const noteId = useId();
  const { jobSheet: sheet, revision } = job;
  const approved = sheet.status !== "DRAFT";
  const headKnown = currentJobId !== undefined;
  const latest = revision?.status === "APPROVED" && headKnown && currentJobId === sheet.jobId;
  const overtaken = approved && headKnown && currentJobId !== sheet.jobId;
  const replaced = revision?.status === "SUPERSEDED" || revision?.status === "FAILED";
  const waiting = currentApproved === false && currentJobId !== sheet.jobId;
  const changed = new Map(sheet.changes.map((change) => [change.lever, change]));
  const order = [...LEVERS.filter(({ key }) => changed.has(key)), ...LEVERS.filter(({ key }) => !changed.has(key))];
  const first = LEVERS.find(({ key }) => changed.has(key));
  const firstValue = first && sheet.recommended.levers[first.key];
  const nextCheck = first && firstValue !== undefined
    ? `Set ${LEVER_LABELS[first.key].toLowerCase()} to ${shown(firstValue)}${unitOf(first.key) ? `\u00a0${unitOf(first.key)}` : ""}${STATIONS[first.key] ? ` at ${STATIONS[first.key]}` : ""}.`
    : "No setting changed. Run the card as listed.";
  return (
    <>
      <span className="brandw">momentum</span>
      <div style={{ marginTop: 18 }}>
        <div className="lb">Approved job card</div>
        <h2 className="big">{sheet.order.itemCode}{revision ? `, Rev ${revision.number}` : ""}</h2>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
        {replaced
          ? <span className="sx bd"><Icon name="bad" />Replaced by a newer revision</span>
          : overtaken
            ? <span className="sx wn"><Icon name="warn" />Approved, not the latest revision</span>
            : approved
              ? <span className="sx ok"><Icon name="ok" />{latest ? "Approved, latest revision" : "Approved"}</span>
              : null}
      </div>
      {approved && sheet.cardUri && (
        <a className="lk" style={{ display: "inline-block", marginTop: 10 }} href={cardPdfPath(sheet.jobId)} target="_blank" rel="noopener">Open the approved PDF</a>
      )}
      {!approved
        ? <p className="lb" style={{ marginTop: 16 }}>This card has not been approved. Do not run it.</p>
        : replaced || overtaken ? (
          <>
            <p className="lb" style={{ marginTop: 16, fontSize: 15 }}>
              {waiting
                ? "A newer revision is waiting for approval. Check with your supervisor before running this card."
                : "A newer revision exists. Do not run this card."}
            </p>
            {currentJobId && currentJobId !== sheet.jobId && (
              <a className="lk" href={`?job=${encodeURIComponent(currentJobId)}#/operator`}>Open the newest card</a>
            )}
          </>
        ) : (
          <>
            <div className="op-next"><div className="th">Next check</div><p>{nextCheck}</p></div>
            <ul className="op-rows" aria-label="Settings">
              {order.map(({ key }) => {
                const change = changed.get(key);
                const unit = unitOf(key);
                return (
                  <li key={key} className="sr">
                    <div>
                      <div className="sl">{LEVER_LABELS[key]}</div>
                      {change && <span className="sr-only">Changed</span>}
                    </div>
                    <div className="sv">
                      <b>{shown(sheet.recommended.levers[key])}{unit && <small>{unit}</small>}</b>
                      {change && <div className="was">was {shown(change.from)}{unit ? ` ${unit}` : ""}</div>}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
              <button type="button" className="mb p" aria-disabled="true" aria-describedby={noteId}>I received this card</button>
              <NotConnectedNote id={noteId} text="Receipts are not recorded yet. This button sends nothing." />
              <button type="button" className="mb s" onClick={onReport}>Report a mismatch</button>
            </div>
          </>
        )}
      <div style={{ borderTop: "1px solid var(--ln)", marginTop: 20, paddingTop: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <h3 className="th" style={{ margin: 0 }}>Three separate records</h3>
        </div>
        <ul className="op-recs">
          {RECORDS.map((record) => (
            <li key={record}><span className="sx id"><IdleMark /></span><span className="rn">{record}</span><span className="lb" style={{ fontSize: 13 }}>Not recorded yet</span></li>
          ))}
        </ul>
      </div>
    </>
  );
}

/** The mismatch form. Its text stays in this page: no route stores it yet (ARC-M6-13). */
function MismatchSheet({ title, onClose, headingRef }: { title: string; onClose: () => void; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const [kind, setKind] = useState(MISMATCH_KINDS[0]);
  const ids = useId();
  return (
    <section className="ph2 op-sheet" aria-labelledby={`${ids}-h`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h2 id={`${ids}-h`} ref={headingRef} tabIndex={-1} className="brandw" style={{ margin: 0, outline: "none" }}>Report a mismatch</h2>
        <button type="button" className="op-close" onClick={onClose}>Close</button>
      </div>
      <div className="lb" style={{ marginTop: 6 }}>{title}</div>
      <form onSubmit={(event) => event.preventDefault()} noValidate>
        <fieldset>
          <legend className="first">What does not match?</legend>
          {MISMATCH_KINDS.map((option) => (
            <label key={option} className={`rd${kind === option ? " on" : ""}`}>
              <input type="radio" name={`${ids}-kind`} value={option} checked={kind === option} onChange={() => setKind(option)} />
              <i aria-hidden="true" />{option}
            </label>
          ))}
        </fieldset>
        <label className="q" htmlFor={`${ids}-setting`}>Which setting?</label>
        <select id={`${ids}-setting`} className="op-select" defaultValue="">
          <option value="" disabled>Choose a setting</option>
          {LEVERS.map(({ key }) => <option key={key} value={key}>{LEVER_LABELS[key]}</option>)}
        </select>
        <label className="q" htmlFor={`${ids}-text`}>What do you see?</label>
        <textarea id={`${ids}-text`} className="op-text" placeholder="Type what you see" maxLength={500} />
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20 }}>
          <button type="button" className="mb p" aria-disabled="true" aria-describedby={`${ids}-nc`}>Send to supervisor</button>
          <button type="button" className="mb s" aria-disabled="true" aria-describedby={`${ids}-nc`}>Stop and call supervisor</button>
        </div>
        <NotConnectedNote id={`${ids}-nc`} text="Mismatch reports are not connected yet. These buttons send nothing. Tell your supervisor in person." />
      </form>
      <div className="lb" style={{ fontSize: 13.5, lineHeight: 1.5, marginTop: 16 }}>A mismatch report does not change the card.</div>
    </section>
  );
}

/** The operator's phone view. It has no sidebar or top bar, as in Operator-Phone. */
export function Operator({ theme, toggleTheme }: { theme: Theme; toggleTheme: () => void }) {
  const load = useOperatorJob();
  // The design shows the form beside the card at full width; on a phone it opens on request.
  const [sheetOpen, setSheetOpen] = useState(() => matchMedia("(min-width: 1400px)").matches);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reportRef = useRef(false);
  useEffect(() => {
    if (sheetOpen && reportRef.current) headingRef.current?.focus();
    reportRef.current = false;
  }, [sheetOpen]);
  const job = load.state === "ready" ? load.job : null;
  const title = job ? `${job.jobSheet.order.itemCode}${job.revision ? `, Rev ${job.revision.number}` : ""}` : "";
  const canReport = job !== null && job.jobSheet.status !== "DRAFT";
  return (
    <main id="main" className="op">
      <div className="op-intro">
        <div className="th">Operator handoff</div>
        <h1>The same card, on the operator's phone.</h1>
        <div className="lb">Opens the exact revision the supervisor approved.</div>
      </div>
      <div className="op-notes">
        {NOTES.map(([heading, text]) => <div key={heading}><b>{heading}</b><div className="lb">{text}</div></div>)}
      </div>
      <div className="op-theme"><ThemeSwitch theme={theme} toggle={toggleTheme} /></div>
      <section className="ph2 kr op-card" aria-label="Approved job card" aria-busy={load.state === "loading"}>
        {load.state === "loading" && <p className="lb" role="status" style={{ margin: 0 }}>Reading the approved card.</p>}
        {load.state === "missing" && (
          <>
            <h2 className="brandw" style={{ margin: 0 }}>Approved job card</h2>
            <p className="lb" style={{ margin: "12px 0 0", fontSize: 15, lineHeight: 1.5 }}>{load.text}</p>
          </>
        )}
        {job && <CardView job={job} {...(load.state === "ready" ? { currentJobId: load.currentJobId, currentApproved: load.currentApproved } : {})} onReport={() => { reportRef.current = true; setSheetOpen(true); if (sheetOpen) headingRef.current?.focus(); }} />}
      </section>
      {canReport && sheetOpen && <MismatchSheet title={title} onClose={() => setSheetOpen(false)} headingRef={headingRef} />}
    </main>
  );
}
