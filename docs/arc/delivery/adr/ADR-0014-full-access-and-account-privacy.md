# ADR-0014: Full feature access for verified Google accounts, and what stays private per account

Status: Accepted in `finals-plan.md` (30 November 2026). Open points at the end.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0002, ADR-0003, ADR-0004. Ticket ACC-01, ACC-02.

## Context

Citations are from `arc/ARC-FIN-integration` at `058e08d`.

- With `USTAAD_AUTH_MODE=FIREBASE_SESSION`, these ports are not bound whatever the flags say: metrics (`src/service-ports.js:566`), impact summary (`:573`), current conditions (`:577`), photo diagnosis (`:667`) and approved-photo classification (`:670`, which also requires `HACKATHON_DEMO`). `findSimilarRuns` returns an empty list (`:603-605`) and `findSeenBefore` is not bound.
- Sign-in accepts only `gmail.com` and `google.com` (`src/user-session-auth.js:9`, `:43`). The pitch reserve list refuses other domains at start-up (`src/pitch-claim.js`, `createPitchReserveEligibility`).
- `index.mjs:1082` refuses feedback that names a `lotId`; `index.mjs:1209` refuses similar runs.
- Ownership is carried in the ID: `JOB-USER-<sessionId>-...` and `LOT-USER-<sessionId>-...`, with `sessionId` a hash of project and Firebase UID (`src/user-session-auth.js`, `accountOwnsJob`, `accountOwnsLot`, `principalFrom`). Every verified Google account gets the role `manager`.
- The live revision has the historical evidence, impact, photo and Arc metric flags off (`data/finals-cloud-inventory.md`).

## Decision

1. Any Google account that passes the existing checks (project audience, `google.com` provider, verified email, UID shape, recent sign-in) is accepted. The domain check is removed from sign-in and from the reserve list parser.
2. Port binding depends on flags and configuration only, never on the sign-in mode or on `HACKATHON_DEMO`.
3. Shared with every signed-in account: the item catalog values Arc metrics return, the modeled history in `prepagent.lots`, model scores, the held-out impact summary, the ten approved photos, the sample orders, weather readings.
4. Private to one account: lots, revisions, jobs, job cards, PO reviews, uploads, Arc sessions, turns, runs and traces, live lots and events (`account_live/{sessionId}`), `account_plans`, `account_capacity`. A request for another account's record answers 404 with the same body as a missing record.
5. `POST /evidence/diagnose-photo` accepts `lotId` only when `accountOwnsJob` or `accountOwnsLot` (or the demo equivalents) is true; otherwise 404. Today any matching string is published (`src/commands/photos.js`, `diagnoseUploadedPhoto`).
6. `GET /impact/summary` gets `requireSupervisor`. It has none today (`index.mjs:1179-1181`), so turning the flag on would expose a BigQuery-backed route without sign-in.
7. Approval does not change: checkbox, revision fingerprint, `beginApproval`, human only. No Arc tool approves.
8. Real orders stay refused (`index.mjs` `purchaseOrderPolicy.acceptRealOrders: false`) and the sample allowlist stays. Replaced by ADR-0020.
9. Per-account rate limit (ACC-02): the limiter's `getSessionId` also reads the Firebase principal. Today it reads only the demo cookie (`index.mjs:209-215`), and the `/api/*` style limiters run before sign-in is verified, so the account limit has to be applied after `requireSupervisor` (and in the Arc auth step) and not in the existing pre-auth middleware. The counter is in memory per instance, like the current one.

## Plan points that do not fit the code

- **Feedback `lotId` (`index.mjs:1082`).** The plan removes it. It is an isolation rule more than a sign-in limit. `sql/similar_runs.sql:11-16` and `sql/seen_before.sql:43-48` read `prepagent.feedback.operator_note` joined on `lot_id`, with no owner filter. If an account could set `lot_id` on a lot others see, its note would be shown to them. `saveLinkedFeedback` requires the lot's order ID to equal the TEST- job's order ID (`src/linked-feedback-service.js`), which may block this in practice (UNVERIFIED against the table). Recommendation: keep the refusal. Needs the owner's decision.
- **Existing operator notes.** Turning history evidence on shows notes already in `prepagent.feedback` to every account. Their content and origin are UNVERIFIED. Check them with a read-only query before enabling, or drop notes from the two queries' output for account sessions.
- **"Every port available and every route 200".** Not achievable as written. `getInsights` has no live adapter in `createConfiguredServicePorts` (only the local mock, `src/service-ports.js:429`), so `/insights/summary` stays unavailable. The legacy `/api/agents/*` routes answer 503 and `/job-sheets/render.pdf` is disabled on Cloud Run by design (`index.mjs:972-980`). The access test should list these as expected refusals.
- **Current conditions.** The port reads `sensor_readings`, whose rows carry a `simulated`, `live` or `unverified` source (`src/schemas.js`, `SensorProvenanceSchema`). No sensor feed exists, so every screen that shows it must keep the source label.
- **Photo ports sit behind the Gemini gate** (`src/service-ports.js:641` returns early). See ADR-0018.

## Alternatives

- Keep a domain or address allowlist. Rejected by the owner decision of 30 November.
- A separate read-only role for unknown accounts. Rejected: it keeps two code paths and blocks features.
- Copy history into per-account data. Rejected: a second source of truth.

## Consequences

- Failure modes: Firebase unavailable gives 401 or 503 as today; a missing flag or adapter gives `SERVICE_UNAVAILABLE` for that feature only; an ownership lookup that cannot run fails closed.
- Retries: no new server retries.
- Quotas: the shared Gemini budget now serves any account. Live limits at the inventory: day 300, session 40, address 120, minute 20, session minute 6, ₹600 (₹800 is approved for 3 to 5 December), 10 lot plans per session. One account can use at most its session share; several accounts can exhaust the day. The reserve covers presenters.
- Cost per day: Gemini is bounded by the day cost cap. BigQuery is bounded per query by the existing byte caps (50 MiB default, 80 MiB prediction, 100 MiB optimizer) but there is no daily bound until the query quota in plan section 9 is set. Number of accounts at demo load is not stated, so a daily total is UNVERIFIED.
- Planning with history evidence on may approach the 60 s limit. Time all five samples; the flag is the kill switch.
- Rollback: move traffic to the prior revision, or turn the individual flags off. No stored data changes shape.
