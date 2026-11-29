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
- Open: an example note beside the pre-filled moisture on the Arc conditions screen needs a founder decision, because screens carry no source captions (ARC-M6-23).

### Related tickets, written in full when they start
- ARC-QA-07 Arc answers and behaviour (P0): in-scope questions are answered consistently, and safety blocks use the wording J11 sets for each path.
- ARC-QA-10 Limits and API rules (P2): paid queries, uploads and feedback are bounded, including contention between parallel budget reservations.
