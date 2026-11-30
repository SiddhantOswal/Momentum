# Release hardening before the finals

Added 2026-11-29. These tickets close faults found in end-to-end testing of the build before release. Owner role in brackets.

### ARC-QA-01 Recover from refused Gemini requests (P0)
- Goal: a short capacity refusal from Vertex AI does not fail an order read, a photo check, an explanation or an Arc message, and a failure that remains is reported as what it is.
- AC: AC11.13 in the product spec. Every request is charged to the budget; Arc's limits on calls in a turn are unchanged by a retry; Arc reports a Vertex or safety failure under its Gemini code, not as a records failure; a failed photo call is logged with its code and HTTP status and no provider text.
- Depends on: ADR-0012. Owner: AI engineer.
- Test plan: `test/gemini-transient-retry.test.js`, `test/arc-gemini-retry-turn.test.js`, `test/arc-gemini-failure.test.js`, the failure-handling eval; then a live set of order reads, photo calls and Arc turns on the test service.
- Not covered here: storing and showing who wrote an explanation (ARC-QA-03), contention between parallel budget reservations (ARC-QA-10), the project's Vertex AI quota, and the separate safety wording per path that J11 sets (ARC-QA-07).

### ARC-QA-02 Plan every sample order (P0)
- Goal: all five sample orders can be planned and approved in New Lot and in Arc.
- AC: each sample carries an order ID in the `TEST-` namespace and a paper type and supplier labelled on the job card as sample defaults; a live plan with any other order ID is refused before any paid step with the reason; approved cards for PO1 line 1 (PKBX0041, 1,300), PO2 line 1 (PKBX0089, 6,000), PO3 line 1 (BXCR100E, 1,500), PO4 line 2 (PKBX0248, 600) and PO5 line 1 (PKBX0119, 900).
- Depends on: ARC-QA-01. Owner: backend engineer. Paper type and supplier have no source on the orders; recycled paper from SUP-D is the founders' choice of default.
- Test plan: `test/sample-order-context.test.js`, the PO injection eval, then both routes on the test service.
- Eval change: PI-03 planted text in a PO2 order number that nothing checked. PO2 now has an order ID, so the read is refused, and the case asserts the refusal.
- Not covered here: storing each value's source in the job record (ARC-QA-03).

### ARC-QA-03 Truthful records (P0)
- Goal: job records, cards and PDFs state only what happened, including where each condition value came from and who wrote the explanation.
- AC: a typed humidity or temperature outside the plant's range is refused; the approved PDF prints the recorded approval time in UTC, product units and "modeled history" for similar lots, and a character without a bundled font does not block the card; humidity, temperature and paper moisture each carry a source on the job record and the PDF (confirmed by operator, example value, public weather record, stored simulated or live reading, typical value for the month), set only after the server confirms it; a stored job without sources still opens and says they were not recorded; the stored explanation says whether Gemini wrote it; a confirmed item or quantity that differs from the order line as read is recorded on the job and printed on the card.
- Depends on: ARC-QA-02. Owner: backend engineer, frontend engineer. Design: ADR-0013.
- Test plan: `test/job-card-truth.test.js`, `test/condition-provenance.test.js`, `test/order-line-difference.test.js`, the New Lot and Arc browser specs, then approved cards for typed, example, weather and stored-reading values on the test service (the month typical value cannot be produced from the screens).
- Rollback: the previous release cannot open jobs that carry the new fields (ADR-0013).
- Known limit: an ideograph below U+20000 that the bundled Chinese font does not hold (for example U+FA6E) leaves a gap on the card without a note.
- Decided 2026-11-29: the pre-filled moisture on the Arc conditions screen reads as a default (muted text, no caption). It can be used as it is, replaced or erased. The job record and PDF name it as the example value.

### ARC-QA-04 The right record on every page (P0)
- Goal: every page that names a lot shows that lot's stored record.
- AC: "Open job card" on Home and the approval steps in Preparation Flow open the named stored card, with the same tick and revision check before approval, and leave a lot in progress in the tab unchanged; a replaced or unreadable card offers no approval; the live lot list holds only drafts that still wait and approved cards, so a draft replaced by a new plan or an edited condition leaves it and a replayed request does not list an approved or replaced job again; Preparation Flow shows its steps as not reached, not "not connected", when there is no lot to show; starting a sample after an approval opens a new lot and keeps one still in progress.
- Depends on: ARC-QA-03. Owner: backend engineer, frontend engineer.
- Operator's phone: with Google sign-in a job belongs to the account, so a second device signed in to the same account reads it and another account is refused (`test/user-session-auth.test.js`, `test/plan-lot-revisions.test.js`). Not yet proven on a live service with two devices.
- Known limits: a replaced draft stays listed if the write that retires it fails; replaying its request removes it. It also stays listed, and replay does not remove it, if the record of a failed approval is lost after a newer plan landed. The approve guard refuses both. An approved card can stay listed as waiting if its approval completes while the plan that made it is still listing it.
- Follow-up for ARC-QA-11: a card that could not be read still marks the earlier steps done; an unregistered or changed draft opened by ID is titled "replaced"; failed and approving cards give no reason for the disabled button; two Preparation Flow link cases.
- Test plan: `test/live-feed-truth.test.js`, `test/live-store.test.js`, the New Lot, Home and Preparation Flow browser specs, then both journeys on the test service with two accounts.

### ARC-QA-05 Claims and wording (P0)
- Goal: the landing page, README, repository guide and screen text say only what the product does and the records show.
- AC: each statement about what Gemini reads, what the operator confirms, how risk is estimated, what the approval screen and Insights show and what photo diagnosis returns matches the prompts and code; the September 2026 scores are described as not an independent test (`data/lot-generator.md`); the unsigned example saving is removed from the README; service limits carry the date they were read; screens drop "plant reading", fixed model notes, "reference run", recovery choices that do not exist, "every view is labelled" and the fixed delivery step, and modeled figures on Insights say modeled; footer entries without an address are removed.
- Depends on: ARC-QA-04. Owner: frontend engineer, copy editor.
- Release condition: the landing page describes photo classification, which is off under Google sign-in until ARC-QA-14. If ARC-QA-14 does not ship, remove that section. ARC-QA-14 also revises the README note about switched-off features.
- Test plan: the browser specs, a rebuilt `public/site`, compliance and copy review of every changed sentence against its source.
- An operator's own 7.3, entered or stored earlier, is recorded as confirmed; only the untouched default is the example.
- Moved to ARC-QA-14, because these screens offer features that are off under Google sign-in until it ships: "similar past lots" wording (New Lot, Recovery, Preparation Flow), "Use last dataset value", the photo and approved-photo invitations, the impact summary message, and the upload wording on the order step.
- Moved to ARC-QA-06: the unrecorded "7 of 10" photo result in the README and repository guide. Moved to ARC-QA-11: the Explorer evidence list, and the landing stamp that covers the last job-card value.

### Items handed to later work
- ARC-QA-06 (approved photos): replace the unrecorded "7 of 10" result in the README and repository guide with a dated, recorded run. Owner: AI engineer. Carried by ARC-FIN-PHO-01 and ARC-FIN-INS-06 (`ARC-FIN-finals.md`).
- ARC-QA-14 (every feature for Google accounts): restore or correct the wording listed under ARC-QA-05, and the Arc metric examples in `config/arc-scope.json`. Owner: frontend engineer. Carried by ARC-FIN-ACC-01. If it does not ship, correct every one of those statements and screens, and remove the landing photo section.
- ARC-QA-11 (layout and accessibility): the Explorer evidence list, the landing stamp over the last job-card value, and the items ARC-QA-04 left open. Owner: frontend engineer. Not yet carried by another ticket.

### Related tickets, written in full when they start
- ARC-QA-07 Arc answers and behaviour (P0): in-scope questions are answered consistently, and safety blocks use the wording J11 sets for each path.
- ARC-QA-10 Limits and API rules (P2): paid queries, uploads and feedback are bounded, including contention between parallel budget reservations.
