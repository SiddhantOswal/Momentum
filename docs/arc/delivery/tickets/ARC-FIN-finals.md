# Finals: Insights, Gemini reliability and full access

Tech lead, 30 November 2026. Source: `../finals-plan.md`, spec section 13 (`../02-product-spec.md`), requirements section 10. Architecture decisions ADR-0014 to ADR-0019 (access, latest lot, snapshot, Arc summary, photos, release evidence) are written separately by the architect.

All tickets are P0: nothing is cut without the owner's decision. If a checkpoint slips, ask; the order to recommend protecting is access, photos, latest-lot cards, summary, Gemini reliability, remaining cards. Freeze: 2 December 2026, 23:59.

Common to every ticket: follow `../WORKING-PROTOCOL.md`; branch per ticket; read cited lines again on the base commit; after the named tests run `npm test`, `npm run eval:offline`, `npm run build` in `web/` and `npm run test:ui`, and record the browser run here because CI does not run it; QA is independent of the builder and checks that new tests fail when the behaviour is broken. Tests marked "new" do not exist yet. Line numbers are approximate. "Std" cloud rollback is traffic to the prior revision; R2 to R1 is the normal path.

Order: REL-00, REL-02, REL-01; ACC-01 before PHO; INS-01 before INS-02; INS-02 before the other cards and SUM-01; INS-06 last.

Lanes: A access (only writer of `index.mjs`), B photos, C `src/insights/` and lot store, D Insights web files, E Arc, budget and prompts, F release tools and records. A change outside a lane's files goes to that lane's owner.

### ARC-FIN-REL-00 Base and records (P0)
- Goal: one integration branch from the finished QA work, with the finals records.
- Acceptance criteria: `arc/ARC-FIN-integration` cut from the committed QA-05 work (decision log: `5eb3de6`); if that session stopped with uncommitted files, they are reviewed and committed as ARC-QA-05 and the owner is told; requirements, spec, ADR-0014 to ADR-0019, tickets and decision log written; branches pushed only after the reference-material check.
- Files: `docs/arc/delivery/01-business-requirements.md`, `docs/arc/delivery/02-product-spec.md`, `docs/arc/delivery/tickets/ARC-FIN-finals.md`, `docs/arc/delivery/STATUS.md`, `docs/arc/delivery/WORKING-PROTOCOL.md`, `docs/arc/delivery/finals-plan.md`; new ADR files under `docs/arc/delivery/adr/`
- Depends on: Nothing.
- Owner role: Release manager, with business analyst, product manager and architects.
- Test plan: Branch ancestry read with `git log`; `node scripts/quality/check.mjs` as the hooks run it; no path under `docs/arc/reference/` in the pushed range.
- Rollback: Records only; revert the commit.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

### ARC-FIN-REL-02 Cloud inventory (P0)
- Goal: record the live settings before relying on them.
- Acceptance criteria: read-only record of serving revision, environment names, auth mode, plant ID, bucket access and lifecycle, TTL policies, IAM, Firebase authorized domains; no secret value read; anything not read is marked not checked. Plan section 3 of the inventory lists Firebase domains as not checked.
- Files: `docs/arc/delivery/data/finals-cloud-inventory.md`
- Depends on: REL-00.
- Owner role: Release manager.
- Test plan: Each statement re-read by the verification auditor against its command.
- Rollback: Read-only; none.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

### ARC-FIN-REL-01 Release R1 (P0)
- Goal: put the existing QA work live as the safe rollback target (ADR-0013).
- Acceptance criteria: a change record before each cloud step; `--no-traffic` tag with a complete environment file; PO1 checked in New Lot and in Arc with two accounts; then traffic; `d67dc57` kept (F8.1, F8.4).
- Files: `tools/prepare-release-snapshot.py`, `tools/release-preflight.mjs`, `Dockerfile`, `.dockerignore`; new record under `docs/arc/delivery/changes/`
- Depends on: REL-00, REL-02.
- Owner role: Release manager.
- Test plan: Full local suite, offline evals, web build and browser tests on the R1 commit; signed-in PO1 run on the tag with two accounts; preflight (signed-in parts depend on GEM-02; mark NOT RUN if not available).
- Rollback: Move traffic to `momentum-v3-d67dc57-prod`. Jobs created on newer code are then not readable.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

### ARC-FIN-ACC-01 Full access for every Google account (P0)
- Goal: no feature is blocked by sign-in mode.
- Acceptance criteria: F1.1 to F1.6 and F1.8. Sign-in and demo-mode conditions removed, domain check and reserve email restriction removed, metrics including catalog enabled, photo `lotId` ownership checked. Lot commands answer 404 to another Google account (today `src/commands/lot-access.js` answers 403).
- Files: `src/service-ports.js` (about lines 566 to 677), `index.mjs` (about lines 1082 and 1209), `src/user-session-auth.js`, `src/pitch-claim.js`, `src/commands/lot-access.js`, `src/commands/plan-lot.js`, `src/commands/update-conditions.js`, `src/commands/photos.js`, `src/commands/authorize.js`, `README.md`, `site/index.html`
- Depends on: REL-00. Precedes PHO.
- Owner role: Backend engineer (lane A; only writer of `index.mjs`).
- Test plan: New `test/google-full-access.test.js` route and port matrix with a second account; `test/user-session-auth.test.js`, `test/google-login-http.test.js`, `test/pitch-claim.test.js`; `evals/approval-bypass.test.js`; timed run of five samples with history evidence on against 60 s.
- Rollback: Move traffic to the prior revision. History evidence has its flag as a kill switch.

Results (built and tested offline on 30 November 2026; F1.6 NOT RUN; independent review NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `fc324cf` | `npm test` | 1417 tests: 1415 pass, 0 fail, 2 skipped | Backend engineer |
| `9ce70fd` | `npm run eval:offline` | 215 pass, 0 fail; approval-bypass 40 of 40; suites T4, T5, T11 and T13 are reported NOT BUILT | Backend engineer |
| `9ce70fd` | `npm run build` in `web/` | Built | Backend engineer |
| `9ce70fd` | `PLAYWRIGHT_PORT=4393 PLAYWRIGHT_CHANNEL=chrome npm run test:ui` | 238 passed | Backend engineer |
| `fc324cf` | `node scripts/quality/check.mjs tree` | Passed | Backend engineer |
| base `e8c2f42` with the new and changed tests | `node --test` on the five affected test files | 61 tests: 23 fail, 38 pass | Backend engineer |
| | F1.6, five samples with history evidence on, timed against 60 s | NOT RUN: needs live BigQuery and Vertex AI | |
| | Real Google sign-in on another domain; Firebase settings on the deployed project | NOT RUN: tests use a stand-in for Firebase | |

After the independent check (verdict: merge with fixes)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `8320c21` | `npm test`, `npm run eval:offline`, web build, `npm run test:ui` | 1452 tests: 1450 pass, 0 fail, 2 skipped; 215 of 215; built; 238 passed | Delivery lead |
| `8320c21` | Remove each new check in turn and run `test/google-full-access.test.js` | Each removal fails one test | Delivery lead |

Open: the route matrix covers 11 routes on stand-in services; `getInsights` and `prepareJob` have no adapter in any sign-in mode. The photo `lotId` ownership check applies to Google principals only.

Kept or changed against the ticket text:

- Feedback that names a `lotId` is still refused (404) for Google accounts, on the design review instruction (ADR-0014 on `arc/ARC-FIN-integration`, `027a1e5`). `sql/similar_runs.sql` and `sql/seen_before.sql` show operator notes joined on `lot_id` to every account. It stays until the owner decides.
- `GET /impact/summary` needs a session when Google sign-in is on. With it off the route is unchanged, because `/classic` calls it without one (`src/ui/workflow.js`).
- `USTAAD_ENABLE_HISTORICAL_EVIDENCE` off: history routes answer unavailable, and Google accounts still plan, with no past lots.
- Approved photos still need `USTAAD_SYNTHETIC_ONLY=true` besides their own switch.
- `getInsights` and `prepareJob` have no adapter in any sign-in mode; `GET /insights/summary` answers unavailable.
- The catalog metric was already enabled in `config/arc-metrics.json`.
- `site/index.html` needed no change. `public/site/login.html` was rebuilt without the domain message.

Existing operator notes can reach these places once history is on (contents not read; no cloud call was made):

- `POST /evidence/seen-before` (`notes`), also inside the upload diagnosis response (`pastCases`). `/classic` prints them (`src/ui/components.js`).
- `POST /risk/similar-runs` and the `evidence` of a planned draft (`operatorNote`), stored with the job and returned by `POST /jobs` and `GET /jobs/:id`. `/classic` prints them (`src/ui/workflow.js`).
- No use of either field was found in `web/src`. The explanation prompt leaves notes out (`src/google-cloud/risk-evidence-service.js`), the PDF prints only lot, order, date and defect, and Arc answers drop them.

### ARC-FIN-ACC-02 Per-account limits (P0)
- Goal: open access cannot drain the shared budget or BigQuery.
- Acceptance criteria: F1.7. Per-account rate limit in addition to the address limit; tighter limit and bounded cache for BigQuery routes; byte caps kept. Values confirmed by the owner (F-Q4).
- Files: `index.mjs` (about lines 205 to 262), `src/request-guardrails.js`; services under `src/google-cloud/` and new `src/insights/` that query BigQuery
- Depends on: ACC-01; BigQuery routes from INS-04 and INS-05.
- Owner role: Backend engineer.
- Test plan: `test/rate-limit-http.test.js`; new `test/insights-query-cost.test.js`.
- Rollback: Move traffic to the prior revision. A BigQuery daily quota, if set, is removed by removing the override.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

Owner values of 30 November 2026: 60 database-backed requests an hour and 500 a day for each account (`config/account-limits.json`); presenter accounts, as set in `USTAAD_PITCH_RESERVE_ACCOUNTS`, are not counted. Counted: the routes and Arc tools listed in `src/account-query-limit.js`. Planning stays under the daily lot-plan limit and the impact summary is cached, so neither is counted. Counts are kept per service instance. Not counted, so this does not yet bound database spend: reads of a stored job record (`GET /jobs/:id`, card, approval, feedback, Arc `get_job` and `get_job_card`), the history lookup after a photo upload (bounded by the upload limit), and repeated planning attempts that fail. Not done here: the general per-account request limit of ADR-0014 item 9, a bounded result cache and a project daily BigQuery quota (release owner). A cross-site page can use a signed-in account's allowance through a plain GET. `test/account-query-limit.test.js` passes (6 tests); full suites NOT RUN until the milestone merge.

Stored operator notes, read on 30 November 2026 from `prepagent.feedback` (read-only query, 100 MB cap): 114 rows, 11 distinct notes, no email address or ten-digit number found by pattern. Ten are the note texts of the modeled history; one row holds a repeated "AUDIT TEST" string written during the 29 November audit. Corrected the same day: that row has no lot ID, and both history queries show a note only through a lot (`sql/similar_runs.sql` requires `lot_id`; `sql/seen_before.sql` joins on it), so no account sees it. The row is left in place and no data was changed.

Batch 1 testing, 30 November 2026, on `12483fc`: `npm test` at `2a87685` 1530 tests, 1526 pass, 2 fail (both from the missing release file entry, fixed in `12483fc`), 2 skipped; evals 231 of 231; web build ok; browser 246; security review conditional go; independent test merge with fixes. Its required fixes (Arc names the wait; tests for the Arc wiring and the quantity check) are committed and affected tests pass; full suites NOT RUN after them. A normal demo run measured with mocked routes uses about 2 to 4 counted requests. Accepted as limits unless the owner says otherwise: stored job reads are not counted; invalid requests use allowance.

### ARC-FIN-PHO-01 Ten approved photos (P0)
- Goal: show and classify each approved photo on the product path.
- Acceptance criteria: F5.1 to F5.5. Update the provenance sentence in the photo list and the consent reference to the 30 November confirmation.
- Files: `src/google-cloud/approved-photo-service.js`, `config/approved-photos.json`, `src/commands/photos.js`, `index.mjs` (registration, via lane A), new `src/photo-routes.js`, `web/src/pages/PhotoDiagnosis.tsx`, `web/src/pages/photo/api.ts`, `web/src/pages/photo/photo.css`, `web/src/pages/photo/example-specimen.jpg` (remove)
- Depends on: ACC-01.
- Owner role: Backend and frontend engineers (lane B).
- Test plan: `test/approved-photo-service.test.js` (inline bytes, hash mismatch, no names or labels in responses), `test/browser/explorer-photo.spec.js`; recorded inspection of all ten.
- Rollback: Move traffic to the prior revision. Classification flag off.

Results (built and tested offline on 30 November 2026; inspection of the ten photos NOT RUN; independent review NOT RUN)

Commits `ca1f9c1`, `1cc62fd`, `f196b87`.

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `e5b2a2e` | `npm test` | 1455 tests: 1453 pass, 0 fail, 2 skipped | Engineer, lane B |
| `e5b2a2e` | `npm run eval:offline` | 231 pass, 0 fail; photo-injection 16 of 16; approval-bypass 40 of 40 | Engineer, lane B |
| `e5b2a2e` content | `npm run build` in `web/` | Built | Engineer, lane B |
| `e5b2a2e` content | `PLAYWRIGHT_PORT=4397 PLAYWRIGHT_CHANNEL=chrome npm run test:ui` (run just before the commit) | 243 passed | Engineer, lane B |
| `e5b2a2e` | `node scripts/quality/check.mjs tree` | Passed | Engineer, lane B |
| base `db21bfd` with the new and changed tests and `src/photo-sanitize.js` | `node --test` on the Node test and eval files changed for PHO-01 and PHO-02 | 125 tests: 77 pass, 48 fail. Browser tests were not run against the base | Engineer, lane B |
| | F5.5, inspection of all ten photos for people and branding, and their orientation once metadata is removed | NOT RUN: the images are not available locally | |
| | Metadata removal and serving of the ten real objects; Vertex classification with inline bytes | NOT RUN: no cloud call. Tests use synthetic files | |

Notes:

- The Arc defect screen also shows the selected photo, since its sentence saying photos are not served would have become untrue (`web/src/components/arc/DefectScreens.tsx`).
- Listing and images need `USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION` and `USTAAD_SYNTHETIC_ONLY`, but no live model setting. Switching the flag off hides the photos as well as classification.
- A verified photo is cached per instance. A changed or withdrawn object stays served until the instance restarts; the browser keeps it for up to one hour.

### ARC-FIN-PHO-02 Upload with Gemini (P0)
- Goal: accept a user photo safely and diagnose it.
- Acceptance criteria: F6.1 to F6.8.
- Files: new `src/photo-sanitize.js`, `src/google-cloud/defect-diagnosis-service.js`, `src/commands/photos.js`, `index.mjs` (via lane A), `prompts/photo/v1/diagnosis.txt`, `web/src/pages/PhotoDiagnosis.tsx`, `web/src/pages/photo/api.ts`
- Depends on: PHO-01, ACC-01; F-Q3, F-Q4.
- Owner role: Backend, AI and frontend engineers (lane B).
- Test plan: New `test/photo-sanitize.test.js`; `test/defect-diagnosis-service.test.js`; new `evals/photo-injection.test.js` with six or more synthetic cases; live injection run recorded separately; acceptance step 7.
- Rollback: Move traffic to the prior revision. Upload flag off. Reapply the exported bucket lifecycle config.

Results (built and tested offline on 30 November 2026; live injection run NOT RUN; lifecycle rule not applied; daily limit not confirmed; independent review NOT RUN)

Commits `945074a`, `e5b2a2e`.

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `e5b2a2e` | `npm test` | 1455 tests: 1453 pass, 0 fail, 2 skipped | Engineer, lane B |
| `e5b2a2e` | `npm run eval:offline` | 231 pass, 0 fail; photo-injection 16 of 16; approval-bypass 40 of 40 | Engineer, lane B |
| `e5b2a2e` content | `npm run build` in `web/` | Built | Engineer, lane B |
| `e5b2a2e` content | `PLAYWRIGHT_PORT=4397 PLAYWRIGHT_CHANNEL=chrome npm run test:ui` (run just before the commit) | 243 passed | Engineer, lane B |
| `e5b2a2e` | `node scripts/quality/check.mjs tree` | Passed | Engineer, lane B |
| base `db21bfd` with the new and changed tests and `src/photo-sanitize.js` | `node --test` on the Node test and eval files changed for PHO-01 and PHO-02 | 125 tests: 77 pass, 48 fail. Browser tests were not run against the base | Engineer, lane B |
| | Live injection run against Gemini | NOT RUN: no cloud call. `evals/photo-injection.test.js` shows containment in code only | |
| `f7b02e8`, `0e445cc` | Bucket lifecycle rule for `uploads/` applied and read back on 30 November 2026 | One rule, delete at age 30; no aged object observed yet | Delivery lead |
| | Upload on a real phone, including a photo with camera orientation; acceptance step 7 | NOT RUN | |

Before upload is switched on:

- The owner confirms the daily limit (F-Q4). Proposed: `"photoUploads": {"perSessionPerDay": 5}` in `GEMINI_BUDGET_LIMITS`. Unset, upload is off; it also needs `USTAAD_GEMINI_BUDGET_POLICY=budget-v2`.
- The lifecycle rule is applied. The page says uploads are deleted after 30 days and can be recovered for up to 7 more (founders, 30 November 2026). Lifecycle timing is UNVERIFIED, and older `defects/` objects are not covered.

Behaviour to know:

- The limit counts distinct photos per account per IST day. The same photo sent again reuses its object and is not counted, but each run is a Gemini attempt under the shared limits.
- The response no longer carries `photo.uri`, `confidence` or `modelUsage` (ADR-0018). Call cost for uploads has to be read from the budget counters.
- `prompts/photo/v1/diagnosis.txt` was edited in place, so results before and after both record `photo/v1`.
- A visible sign in plain words, with no digit, link, path, address or markup, is shown even if text in the photo caused it. Number words are not filtered.
- Animated WebP and sides over 8192 pixels are refused. The 8192 value is a proposal; ADR-0018 gives none.

Independent test of the combined branch at `0f96ac8` (30 November 2026): merge with fixes. `npm test` 1492 tests, 1490 pass, 2 skipped; evals 231 of 231; browser 243. Its one required fix, a test for the approved-photo hash check, is committed. Security review at `d781127`: conditional go; the many-parts upload fault is fixed in `0f96ac8`.

Open before upload is switched on: lifecycle rule applied and read back; owner values for the daily limit and retention; live injection run; upload from a real phone. Open before release: per-account limits (ACC-02); review of stored operator notes before history evidence is on; inspection of the ten photos. Recorded, not fixed: concurrent uploads can get 503 while slots remain (seen on the test double only); bytes inside kept JPEG segments are not decoded; a storage outage uses a daily slot.

### ARC-FIN-INS-01 Plan index and due date (P0)
- Goal: know each account's latest planned lots.
- Acceptance criteria: `account_plans/{sessionId}` written inside the `makeCurrent` transaction, at most 20 entries with lot, job, `plannedAt`, quantity, baseline and recommended settings, scrap and cost, saving, changes and due date; status read from `lot_revisions`; due date captured at planning; stored schemas stay readable by R1; both routes write the same entry (F2.5, F2.6, F3.8). TTL for the new collection recorded.
- Files: `src/google-cloud/firestore-lot-store.js` (about line 283), `src/state-schemas.js`, `src/commands/plan-lot.js`, `src/purchase-order-review.js`, `src/arc/tools/plan-lot.js`, new files under `src/insights/`
- Depends on: REL-00; ADR for latest lot.
- Owner role: Data and backend engineers (lane C).
- Test plan: New `account-plan-index` test; `test/firestore-lot-store.test.js`; `test/arc-lot-parity.test.js`.
- Rollback: Move traffic to the prior revision. R1 ignores the new collection.

Results (built on branch `arc/ARC-FIN-INS-01-plan-index`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `56a13b2` | `node --test test/account-plan-index.test.js` | 9 pass, 0 fail | Backend engineer (builder) |
| `3557a1f` | `node --test test/account-plan-capture.test.js` | 6 pass, 0 fail | Backend engineer (builder) |
| `3557a1f` | 13 single changes to the new source lines, each run against the two files above | Each made at least one test fail | Backend engineer (builder) |
| `e5094cf` | `npm test`, including `test/firestore-lot-store.test.js` and `test/arc-lot-parity.test.js` | 1418 tests: 1416 pass, 0 fail, 2 skip | Backend engineer (builder) |
| `e5094cf` | `npm run eval:offline` | 215 pass, 0 fail; suites reported NOT BUILT are unchanged | Backend engineer (builder) |
| `e5094cf` | `npm run build` in `web/`, `npm run test:ui` | NOT RUN (no file under `web/` changed) | |
| | Live Firestore, TTL policy (`changes/2026-11-30-account-plans-ttl.md`) | NOT RUN | |

- A planned order ID longer than 120 characters, or item code longer than 80, is refused with a validation error before planning: the index schema in ADR-0015 stops there, and the failure would otherwise come after planning.

Repair round 1, after independent QA of `82cc1d2` (merge with fixes). QA of the repair NOT RUN.

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `0b4dfb8` | `npm test` | 1424 tests: 1422 pass, 0 fail, 2 skip | Backend engineer (builder) |
| `0b4dfb8` | `npm run eval:offline` | 215 pass, 0 fail | Backend engineer (builder) |
| `0b4dfb8` | 10 single source changes: Singapore day (two ways), lot ID match removed, caller abort swallowed, null scrap percentage as 0, index read outside the transaction, both length limits moved by one either way | Each made a test fail | Backend engineer (builder) |

Known limits, behaviour unchanged:

- Changed by INS-10. Superseded drafts count toward the 20 entries. On the fake store, one approved lot followed by 20 plans of a second lot dropped the approved lot from the index; after the last draft was superseded by a condition edit, `latestPlan` returned `no_plan` although the approved revision still exists.
- Concurrent plans by one account contend on the index document. On the fake store, 2 or 3 at once all committed; with 4, 5 and 6 at once, 1, 2 and 3 were refused with `SERVICE_UNAVAILABLE`. Live Firestore behaviour is UNVERIFIED.
- The index schema is strict. If a later release adds a field and is rolled back, the older release fails to read the documents already written with it, and planning is blocked for those accounts until the documents are deleted.
- Open: the live value of `USTAAD_ENABLE_DURABLE_PO_REVIEWS` was not read. With it off every entry reads `review_unavailable`.

### ARC-FIN-INS-02 Latest-lot cards (P0)
- Goal: quantity, scrap, saving, changed settings, bars and settings card from the latest plan.
- Acceptance criteria: F2.1 to F2.8. One snapshot builder serves the page and Arc. Held-out month totals leave the page; `/impact/summary` stays. `Sections.tsx` split into one file per card first.
- Files: new `src/insights/snapshot.js`, `index.mjs` (via lane A), `web/src/pages/Insights.tsx`, `web/src/pages/insights/Impact.tsx`, `web/src/pages/insights/Sections.tsx`, `web/src/pages/insights/insights.css`
- Depends on: INS-01.
- Owner role: Backend (lane C) and frontend (lane D) engineers.
- Test plan: New `insights-page-http` test; browser spec with two accounts, extending `test/browser/home-insights.spec.js`; card-by-card check against `GET /jobs/:id` in both themes and phone width.
- Rollback: Move traffic to the prior revision.

Results (backend for `latestPlan` and `models` only; the ticket is not complete)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `e5094cf` | `node --test test/insights-page-http.test.js` | 10 pass, 0 fail | Backend engineer (builder) |
| `e5094cf` | 12 single changes to the route, snapshot and registration, each run against that file | Each made at least one test fail | Backend engineer (builder) |
| `e5094cf` | `npm test` and `npm run eval:offline` | 1416 of 1418 pass, 2 skip; evals 215 of 215 pass | Backend engineer (builder) |
| | Web cards, browser spec, card check against `GET /jobs/:id` in both themes and phone width, `npm run test:ui` | NOT RUN | |

- `history`, `softwareChecks`, `photoAccuracy`, `jobCard`, `delivery`, `planning` and `capacity` return `unavailable` with `not_connected`.
- A request with any query parameter is refused with 400.
- Arc does not read the snapshot yet (SUM-01).

Web results (branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `22e26db` | `Sections.tsx` split into one file per card; `home-insights.spec.js` | 18 pass | Frontend engineer (builder) |
| `80d9a12` | `npm run build` in `web/`; `home-insights.spec.js` | Build passed; 31 pass after one fix to the Retry button names | Frontend engineer (builder) |
| `73d6755` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npm run test:ui` | Build passed; 264 pass, 0 fail | Frontend engineer (builder) |
| `73d6755` | `npm test`; `npm run eval:offline` | 1416 of 1418 pass, 2 skip; evals 215 of 215 pass | Frontend engineer (builder) |
| `3a9af3b` | Browser spec at this commit run against the source of `22e26db` | 30 fail, 14 pass | Frontend engineer (builder) |
| `3a9af3b` | Five single source changes (stale answer kept, hyphen minus, job ID unchecked, no session wait, no reread) | Each made at least one test fail | Frontend engineer (builder) |
| `73d6755` | Screenshots, ready and empty, light and dark, 1440 px and 375 px, stubbed responses; not committed | 8 taken; 3 looked at by the builder | Frontend engineer (builder) |
| | Card check against `GET /jobs/:id` on a live backend (F2.1, F2.6, F3.16) | NOT RUN (browser responses are stubbed) | |

- The trade-off is not in `GET /insights/page`. The settings card reads the defect rates from `GET /jobs/:id` for the same job and words the rises as Arc does (`tradeOffLine`). The design's change in points is not shown.
- The Measured savings card now reads "Scrap and savings figures are modeled.", because the ordered quantity comes from the purchase order. The design HTML still has the earlier sentence.

Fixes after the results above (independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `54150b9` | New card test run against a build of the earlier `MeasuredSavings.tsx` | 1 fail | Frontend engineer (builder) |
| `f07ac51` | Two new conveyor tests (dark, light) run against a build of the earlier `insights.css` | 2 fail | Frontend engineer (builder) |
| `f07ac51` | Conveyor screenshots at 1440 px before and after, both themes, stubbed responses; not committed | Files identical byte for byte | Frontend engineer (builder) |
| `f07ac51` | Screenshots after the change, 375 px both themes and 720 px light; not committed | Schematic below the text and button | Frontend engineer (builder) |
| `f07ac51` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npm run test:ui`; `npm test` | Build passed; browser 269 pass, 0 fail; unit 1416 of 1418 pass, 2 skip | Frontend engineer (builder) |
| | `npm run eval:offline` on these commits; real phone; widths 768 to 1023 px | NOT RUN | |

- Below 768 px the schematic follows the text and Pause button, is drawn with the machine at most 440 px wide, and the card takes the stage colour.

### ARC-FIN-INS-03 Low-confidence warning (P0)
- Goal: warn from model status, including for accounts with no lots.
- Acceptance criteria: F3.1; also F3.2 for the model chart and its reading notes.
- Files: `web/src/pages/Insights.tsx`, `web/src/pages/Home.tsx`, `web/src/pages/home/data.ts`, `web/src/pages/insights/Sections.tsx`, `web/src/pages/insights/ModelFit.tsx`, `src/commands/status.js` (read)
- Depends on: INS-02.
- Owner role: Frontend engineer (lane D).
- Test plan: Browser spec with no lots; `test/status-model-use.test.js`.
- Rollback: Move traffic to the prior revision.

Results (built on branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `3a9af3b` | `home-insights.spec.js` | 44 pass, 0 fail | Frontend engineer (builder) |
| `3a9af3b` | Same spec run against the source of `80d9a12` | 14 fail, 30 pass | Frontend engineer (builder) |
| `73d6755` | `npm run test:ui`; `npm run build` in `web/` | 264 pass, 0 fail; build passed | Frontend engineer (builder) |
| `73d6755` | `npm test`, including `test/status-model-use.test.js`; `npm run eval:offline` | 1416 of 1418 pass, 2 skip; evals 215 of 215 pass | Frontend engineer (builder) |
| | Check against a live backend, both themes | NOT RUN | |

- `advisory` and `abstain` both raise a warning. An `abstain` model reads "<name> model: no estimate" and "The planner does not use it.", following `targetUseNote` in `config/model-acceptance.json` and `src/schemas.js`. No model is `abstain` in that file today.
- The model chart on Insights and the model tiles on Home mark only `advisory`; an `abstain` model with a recorded score would show it there without a mark. Not changed.

Abstain warning (independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `585a9d2` | Two new tests (Home, Insights) run against a build of the earlier `LowConfidenceNotice.tsx` | 2 fail | Frontend engineer (builder) |
| `f07ac51` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npm run test:ui`; `npm test` | Build passed; browser 269 pass, 0 fail; unit 1416 of 1418 pass, 2 skip | Frontend engineer (builder) |
- Changed copy on the Insights model chart when scores cannot be read: "Model scores are not available right now." (spec 13, F3). Home keeps its earlier sentence.

### ARC-FIN-INS-04 What moved the estimate (P0)
- Goal: explain the latest owned job without Gemini.
- Acceptance criteria: F3.3 to F3.5.
- Files: `index.mjs` (via lane A), new files under `src/insights/`, `sql/explain.sql`, `src/google-cloud/risk-evidence-service.js`, `web/src/pages/insights/Attribution.tsx`
- Depends on: INS-02.
- Owner role: Backend engineer (lane C), frontend engineer (lane D).
- Test plan: New `insights-attribution-http` test: ownership, cache, zero budget reservations, BigQuery failure.
- Rollback: Move traffic to the prior revision.

Results (backend only, branch `arc/ARC-FIN-INS-04-attribution-history`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `8adc456` | `npm test` | 1534 tests, 1532 pass, 2 skipped. One earlier run on the same code failed `rows run by due date, missing dates last, then planned time, then job ID` (`test/insights-planning.test.js`, 50 ms section time-out); it passed alone and on the next full run | Backend engineer (builder), 30 November 2026 |
| `9044e2e` | `test/insights-attribution-http.test.js` against a copy with ownership, cache, currency check, acceptance check or version guard removed one at a time | At least one test fails each time; the file fails on `src/` from `3c3754a` | Backend engineer (builder), 30 November 2026 |
| `9044e2e` | `npm run eval:offline` | 231 of 231 pass | Backend engineer (builder), 30 November 2026 |
| | Live query against the deployed models; time per request | NOT RUN | |
| | Web change (`web/src/pages/insights/Attribution.tsx`) | NOT RUN | |

Web results (branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `38e0cb1` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js` on the same source before the commit | Build passed; 63 pass, 0 fail | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | The same spec against `web/src/pages` of `c36f6d2` | 22 fail, 41 pass | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | Screenshots, ready state, light 1440 px and dark 375 px, stubbed responses; not committed | Taken and looked at by the builder | Frontend engineer (builder), 30 November 2026 |
| | Full browser and unit suites (owner instruction); live backend; empty and unavailable states by eye; real phone | NOT RUN | |

- Web: the card reads `GET /insights/attribution` for the latest plan on load. The lot selector and the button are removed, and the page no longer calls `POST /risk/explanation`. A 409 shows the server sentence without Retry. The three tests of the old button were replaced because F3.4 changed the requirement.

- Flag: `USTAAD_ENABLE_RISK_PREDICTION=true` with `PROJECT_ID`; no Gemini setting is needed. `USTAAD_ENFORCE_MODEL_VERSIONS=true` also guards this route.
- `GET /insights/attribution?jobId=` answers `{ ok, jobId, source, settings, rows }` as in ADR-0016. Refusals: 400 (other or missing parameter), 401, 404 (not the caller's job, or no such job), 409 `CONFLICT` (stored savings not in INR), 503.
- The cache holds 100 jobs per instance, keyed by job and accepted model versions. A cached job reads neither the job record nor the models.

### ARC-FIN-INS-05 Defect history and throughput (P0)
- Goal: monthly modeled history.
- Acceptance criteria: F3.6, F3.7. Share is by main defect (`primary_defect` is the column used by `sql/dash_top_items.sql`). Months May to November; October and November say no modeled lots (checked by query). Throughput by month replaces the weekday sketch.
- Files: new `sql/insights/monthly_history.sql`, new files under `src/insights/`, `web/src/pages/insights/Sections.tsx` and its split files
- Depends on: INS-02.
- Owner role: Data engineer, frontend engineer.
- Test plan: New `insights-history-service` test; one read-only reconciliation with job ID.
- Rollback: Move traffic to the prior revision.

Results (backend only, branch `arc/ARC-FIN-INS-04-attribution-history`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `9a70320` | `npm test` | 1541 tests, 1539 pass, 2 skipped | Backend engineer (builder), 30 November 2026 |
| `9044e2e` | `test/insights-history-service.test.js` against a copy with the cache, the empty-month share or the flag check removed one at a time | At least one test fails each time; the file fails on `src/` from `3c3754a` | Backend engineer (builder), 30 November 2026 |
| `9a70320` | `test/container-build-context.test.js`, `test/release-snapshot-tool.test.js` | Pass: `sql/` is copied into the image and not ignored; the snapshot includes `sql/insights/monthly_history.sql` | Backend engineer (builder), 30 November 2026 |
| | Reconciliation: `bq query --use_legacy_sql=false --location=asia-south1 --maximum_bytes_billed=52428800 < sql/insights/monthly_history.sql` | NOT RUN (no cloud calls in this work); job ID not recorded. Which months hold rows, including October and November, is UNVERIFIED | |
| | Web change | NOT RUN | |

Web results (branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `38e0cb1` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js` on the same source before the commit | Build passed; 63 pass, 0 fail | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | The same spec against `web/src/pages` of `c36f6d2` | 22 fail, 41 pass | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | Screenshots, ready state, light 1440 px and dark 375 px, stubbed responses; not committed | Taken and looked at by the builder | Frontend engineer (builder), 30 November 2026 |
| | Full browser and unit suites (owner instruction); live backend; empty and unavailable states by eye; real phone | NOT RUN | |

- Web: the cards are titled "Modeled defect intelligence" and "Modeled throughput". Throughput shows boxes and lots by month. Months without lots read "No modeled lots".

- New flag `USTAAD_ENABLE_INSIGHTS_HISTORY=true` with `PROJECT_ID`. Off, the section is `unavailable` / `not_configured`. It is separate from `USTAAD_ENABLE_HISTORICAL_EVIDENCE` because this query returns counts only, no operator notes. `.env.example` does not list it yet.
- Byte cap 50 MiB; result cached 10 minutes per instance; a failure is not cached.
- `sharePct` is not rounded.

### ARC-FIN-INS-06 Software checks and photo score (P0)
- Goal: publish real results for the released commit.
- Acceptance criteria: F3.13, F3.14. Both files written only by tools from real runs; added to `.dockerignore` and the release snapshot; README line 68 corrected.
- Files: new `config/release-checks.json`, new `config/photo-accuracy.json`, new tool under `tools/`, `.dockerignore`, `tools/prepare-release-snapshot.py`, `README.md`, `web/src/pages/insights/Sections.tsx`, `web/src/pages/PhotoDiagnosis.tsx`
- Depends on: PHO-01, INS-02; runs last, on the final code.
- Owner role: Release manager (lane F).
- Test plan: New `release-evidence` test; `test/release-config-files.test.js`, `test/release-snapshot-tool.test.js`, `test/container-build-context.test.js`; live ten-photo run.
- Rollback: Move traffic to the prior revision; without matching files the cards show not connected.

Results (software-checks part and both Insights cards, branch `arc/ARC-FIN-INS-06-release-checks`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `fe5db9a` | `node --test` over the files in `test/` and `evals/` that name the changed modules, insights or the release lists, on the same source before the commit | 551 tests, 549 pass, 2 fail: both `release-config-files` tests, because `config/photo-accuracy.json` is on another branch | Release engineer (builder), 30 November 2026 |
| `fe5db9a` | `release-config-files`, `release-snapshot-tool`, `container-build-context` and `release-evidence` on a copy with the photo file of `c31b1a3` and its two allowlist entries added | 25 pass, 0 fail | Same |
| `fe5db9a` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4403 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js` | 66 pass, 0 fail | Same |
| `2c0304a` | `release-evidence` (with the new contracts, reader and tool copied in) and the browser spec against the previous source | Unit: 7 fail, 12 pass. Browser: 5 fail, 61 pass | Same |
| `fe5db9a` | The tool's suite runner against a two-test sample repository with real `npm`, `node --test` and Playwright, on the same source before the commit | Counts, skip and the failing browser test recorded as reported | Same |
| | `tools/record-release-checks.mjs` on this repository; full unit, eval and browser suites; screenshots; live backend; real phone | NOT RUN | |

- Run on the final commit, with a clean tree: `node tools/record-release-checks.mjs`. It writes the file even when a suite fails and then exits 1. `--skip <suite id>` records `not_run`; `--replace` is needed over an earlier record. Browser tests are `not_run` unless the web build passed.
- The deployment sets `USTAAD_RELEASE_COMMIT` to the tested commit. `.env.example` does not list it.
- Merging with the photo branch: keep both `!config/...` lines in `.dockerignore` and both names in `CONFIG_FILES`.
- Ask Insights says "shown on the page" for both sections. Phrases with figures gave 1,148 characters in the longest case against the 975 limit of ADR-0017.
- Open: with both sections recorded, the "shown on the page" phrases make the longest-value case with the widest connecting text 1,207 characters, 7 over 1,200 (972 phrase characters; measured with a temporary test). A Gemini reply that long is refused and the code summary is shown. With the sections not connected the existing test passes.

### ARC-FIN-INS-07 Approved job card (P0)
- Goal: page count and size from the stored PDF.
- Acceptance criteria: F3.15 and the empty and unreadable states in F3.
- Files: `src/google-cloud/job-card-service.js`, new files under `src/insights/`, `web/src/pages/insights/Sections.tsx`
- Depends on: INS-02.
- Owner role: Backend engineer (lane C).
- Test plan: `test/job-card-service.test.js`; compare with the downloaded file.
- Rollback: Move traffic to the prior revision.

Results (backend only, branch `arc/ARC-FIN-INS-04-attribution-history`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `9044e2e` | `npm test` | 1548 tests, 1546 pass, 2 skipped | Backend engineer (builder), 30 November 2026 |
| `9044e2e` | `test/insights-job-card.test.js` against a copy with ownership, cache, approval order or the page-tree check removed one at a time | At least one test fails each time; the file fails on `src/` from `3c3754a` | Backend engineer (builder), 30 November 2026 |
| | A card downloaded from Cloud Storage compared with the section (F3.15) | NOT RUN | |
| | Web change | NOT RUN | |

Web results (branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `38e0cb1` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js` on the same source before the commit | Build passed; 63 pass, 0 fail | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | The same spec against `web/src/pages` of `c36f6d2` | 22 fail, 41 pass | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | Screenshots, ready state, light 1440 px and dark 375 px, stubbed responses; not committed | Taken and looked at by the builder | Frontend engineer (builder), 30 November 2026 |
| | Full browser and unit suites (owner instruction); live backend; empty and unavailable states by eye; real phone | NOT RUN | |

- Web: pages, bytes, lot and approval date. `not_configured` reads "Job card storage is not connected."

- Uses the existing job-card port: `USTAAD_ENABLE_JOB_STORAGE=true`, `USTAAD_ENABLE_BIGQUERY_WRITES=true`, `PROJECT_ID` and a bucket.
- `sections.jobCard`: `ready` with `{ jobId, lotId, itemCode, approvedAt, bytes, pages }`; `empty` / `no_approved_plan`; `unavailable` / `not_configured` or `source_failed` (download refused or failed, or pages not countable).
- Figures cached for 200 jobs per instance.

### ARC-FIN-INS-08 Delivery timeline and planning (P0)
- Goal: due, planned and approved dates with late state.
- Acceptance criteria: F3.9, F3.10, F3.17.
- Files: new files under `src/insights/`, `web/src/pages/insights/Sections.tsx`, `web/src/pages/Planning.tsx` (link and wording check)
- Depends on: INS-02.
- Owner role: Backend and frontend engineers (lane D).
- Test plan: New `insights-planning` test: ties, missing dates, Asia/Kolkata day boundary; hand check.
- Rollback: Move traffic to the prior revision.

Results (backend only, branch `arc/ARC-FIN-INS-08-planning`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `359754a` | `node --test test/insights-planning.test.js test/insights-page-http.test.js` before the last test change | 22 pass, 0 fail | Backend engineer (builder) |
| Before `359754a` | `test/insights-planning.test.js` with the three source files of the change removed | 9 fail, 0 pass | Backend engineer (builder) |
| `359754a` | 10 single source changes: due today as late, missing dates first, no planned-time tie, no job ID tie, missing date as not late, UTC day, revision read twice, index read twice, approved plans dropped, failed revision read skipped | Each made a test in `test/insights-planning.test.js` fail | Backend engineer (builder) |
| `359754a` | `npm test` | 1433 tests: 1431 pass, 0 fail, 2 skip | Backend engineer (builder) |
| `359754a` | `npm run eval:offline` | 215 pass, 0 fail; suites reported NOT BUILT are unchanged | Backend engineer (builder) |
| | Web cards, `web/src/pages/Planning.tsx` check, hand check, `npm run build` in `web/`, `npm run test:ui`, live Firestore | NOT RUN | |

Web results (branch `arc/ARC-FIN-INS-02-lot-cards`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `38e0cb1` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js` on the same source before the commit | Build passed; 63 pass, 0 fail | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | The same spec against `web/src/pages` of `c36f6d2` | 22 fail, 41 pass | Frontend engineer (builder), 30 November 2026 |
| `38e0cb1` | Screenshots, ready state, light 1440 px and dark 375 px, stubbed responses; not committed | Taken and looked at by the builder | Frontend engineer (builder), 30 November 2026 |
| | Full browser and unit suites (owner instruction); live backend; empty and unavailable states by eye; real phone | NOT RUN | |

- Web: connected cards sit above "Not connected yet", which holds only Capacity; its heading text "Sketches only. They need plant data." is unchanged and needs a copy decision. Production planning is 8 columns wide (design 4) to fit the rows (design gap G21). The existing link to Planning is kept; `web/src/pages/Planning.tsx` is unchanged.

- Planning lists the visible entries of the index (ADR-0015 read rules, ADR-0016 section rules): `draft`, `approving` and `approved`. Superseded, failed, pending and missing revisions are left out.
- The late state follows the due date alone, so an approved lot past its due date is late. Nothing records dispatch.
- A failed read of any listed revision makes `planning` unavailable, so a partial list is never shown. `delivery` follows `latestPlan` and reads only up to the newest visible entry.
- A page load now reads the index once and each listed revision once, at most 21 documents.

Known limits:

- Changed by INS-10. Superseded drafts count toward the 20 index entries. On the fake store, one approved lot with a later draft, followed by 20 plans of a second lot, left `planning` with one row (the newest draft); the approved lot and the first lot's draft had dropped out. `planning` can therefore show far fewer than 20 rows while older actionable plans exist. By the INS-01 result, if the remaining draft is then superseded, `delivery` and `planning` read `no_plan`.

Open:

- An approved revision stays visible when its lot is planned again, so one lot can have two rows (approved and draft). ADR-0016 lists entries, not lots; confirm this is intended.

### ARC-FIN-INS-09 Capacity (P0)
- Goal: stage hours that have a basis, and entered operator hours.
- Acceptance criteria: F3.11, F3.12 and the stage table in spec 13.4. BLOCKED for printing hours until F-Q1 is answered; ask the owner before calling the card complete.
- Files: new files under `src/insights/`, `index.mjs` (via lane A, `PUT /insights/capacity`), `src/state-schemas.js`, `web/src/pages/insights/Sections.tsx`
- Depends on: INS-02; F-Q1; design gap G20.
- Owner role: Backend and frontend engineers (lane D).
- Test plan: New `insights-capacity` test: formula, no ink, unconfirmed state, ownership, invalid entry; hand check.
- Rollback: Move traffic to the prior revision. Disable the TTL policy for `account_capacity` if set.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

### ARC-FIN-INS-10 Replaced drafts leave the plan index (P0)
- Goal: re-planning or editing one lot never pushes another lot's actionable plan off the 20 entries (owner decision, 30 November 2026).
- Acceptance criteria: every commit that supersedes a listed revision removes its entry in the same transaction; approved and approving revisions stay; an approved lot survives 20 and more re-plans of another lot; a superseded draft frees its place on re-plan and on condition edit; no read per entry on a plan; existing index documents stay readable; approved and later draft of one lot remain two entries.
- Files: `src/google-cloud/firestore-lot-store.js`, `docs/arc/delivery/adr/ADR-0015-latest-lot-index.md`
- Depends on: INS-01, INS-08.
- Owner role: Backend engineer (lane C).
- Test plan: New cases in `test/account-plan-index.test.js` and `test/insights-page-http.test.js`.
- Rollback: Move traffic to the prior revision. The document schema is unchanged.

Results (independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| Before `4f27f23` | `node --test test/account-plan-index.test.js` with the store change removed | 13 pass, 7 fail | Backend engineer (builder) |
| `4f27f23` | 11 single source changes: entry kept on edit, on re-plan and on failed approval; approving or approved removed on re-plan; index not read or not written without a new entry; unlisting every failed approval; removal after the limit; read outside the transaction; read with nothing superseded; reader showing superseded revisions | Each made a test fail | Backend engineer (builder) |
| `4f27f23` | `npm test` | 1444 tests: 1442 pass, 0 fail, 2 skip | Backend engineer (builder) |
| `4f27f23` | `npm run eval:offline` | 215 pass, 0 fail | Backend engineer (builder) |
| | Live Firestore, `npm run build` in `web/`, `npm run test:ui` | NOT RUN | |

Repair round 1, after QA of `c7e9334` (conditional pass). QA of the repair NOT RUN.

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `0583af0` | `npm test` | 1454 tests: 1452 pass, 0 fail, 2 skip | Backend engineer (builder) |
| `0583af0` | `npm run eval:offline` | 215 pass, 0 fail | Backend engineer (builder) |
| Before `0583af0` | 9 single source changes on the release path, its log line, the unlisted-job check and the snapshot abort handling, and 4 repeated from the first round | Each made a test fail | Backend engineer (builder) |

- A failed approval with a newer plan now releases the revision first and unlists it in a second transaction. If the second step fails, the entry stays, hidden by the reader, and `momentum_plan_index_not_updated` is logged. A condition edit that supersedes a draft still fails closed.
- One earlier `npm test` run on this work also failed "concurrent guarded requests share one re-check of an unverified result" (`test/model-version-binding.test.js`, 2 s time limit). It passed in three isolated runs and in the later full runs; the file is unchanged.

- This replaces the known limits about superseded drafts recorded under INS-01 and INS-08. An approved or newer draft can still leave the index after 20 later entries that were not replaced.
- Open: entries superseded before this change are not removed. Whether any deployed revision has written the collection is UNVERIFIED.
- Open: contention on the index document now includes superseding condition edits and released approvals; not measured, live behaviour UNVERIFIED.

### ARC-FIN-INS-11 Insights QA repairs (P0)
- Goal: repair QA findings M1 to M4, L1 to L3 and L5 on the Insights page.
- Acceptance criteria: F2.7 and F2.8; a lot list change during or after a read, and a return to the tab, read the page again; Retry keeps focus on its card; closing Arc or a failed session read sends no summary.
- Files: `web/src/pages/insights/`, `web/src/pages/Insights.tsx`, `web/src/lib/live.ts`, `web/src/components/Frame.tsx`, `web/src/components/arc/useArcConversation.ts`
- Depends on: INS-02, INS-08, SUM-01.
- Owner role: Frontend engineer.
- Test plan: `test/browser/home-insights.spec.js`, `test/browser/ask-insights.spec.js`.
- Rollback: Revert `659b231` and `7b4b108`.

Results (branch `arc/ARC-FIN-WEB-fixes`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `659b231` | `npm run build` in `web/`; `PLAYWRIGHT_PORT=4399 PLAYWRIGHT_CHANNEL=chrome npx playwright test test/browser/home-insights.spec.js test/browser/ask-insights.spec.js` on the same source before the commits | Build passed; 91 passed | Frontend engineer (builder), 30 November 2026 |
| `2c0304a` source | The new and changed cases against `web/src` of `2c0304a`, in several filtered runs because a time limit cut the first | All 20 failed | Frontend engineer (builder), 30 November 2026 |
| | Full browser and unit suites; live backend; two real accounts in two tabs; real phone; screenshots | NOT RUN | |

- Design differences: Capacity drops the "Production schedule: No feed" row, because the Production planning card lists planned lots by due date, and the heading reads "A sketch only. It needs plant data." The attribution note names bar direction, not a colour.
- A replaced case: "a second press while the connection is being read starts nothing" assumed a press survived closing Arc. A close now drops it, and the next press sends the one turn.
- Known limit: with two windows visible side by side, a sign-in in one is noticed by the other only when its lot list changes or it is hidden and shown again.
- Open: after a failed session read, Arc opens and sends nothing, with no message of its own; the copy needs a design decision.

### ARC-FIN-SUM-01 Ask Insights (P0)
- Goal: a checked 5 to 10 sentence summary through Arc.
- Acceptance criteria: F4.1 to F4.10.
- Files: `config/arc.json`, `config/arc-models.json`, new `prompts/summary/v1/`, new tool under `src/arc/tools/`, `src/arc/tools/index.js`, `src/arc/answer-checks.js`, `src/arc/turn-runner.js`, `src/state-schemas.js`, new `src/insights/snapshot.js` (from INS-02), `web/src/components/Frame.tsx`, `web/src/components/arc/ArcPanel.tsx`, `web/src/components/arc/useArcConversation.ts`, `web/src/pages/Insights.tsx`
- Depends on: INS-02; final coverage check after INS-03 to INS-09.
- Owner role: AI engineer (lane E), frontend engineer.
- Test plan: New `arc-page-summary` test with adversarial outputs; `test/tool-registry.test.js`; `evals/numeric-fidelity.test.js`; browser spec; acceptance step 6.
- Rollback: Move traffic to the prior revision. The fallback summary covers Gemini-only trouble.

Results (backend only, branch `arc/ARC-FIN-SUM-01-ask-insights`; the ticket is not complete; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `fb392f6` | `npm test` | 1521 tests, 1519 pass, 0 fail, 2 skip | AI engineer (builder) |
| `fb392f6` | `npm run eval:offline` | 221 of 221 pass; six new cases (NF-SUM-1 to 4, PI-SUM-1, BYP-SUM-1) | AI engineer (builder) |
| `fb392f6`, working tree before commit | 36 single changes to the checker, turn path, fact builder, budget wiring and tool, each run against `test/arc-page-summary.test.js` and `test/tool-registry.test.js` | Each made the run fail. Without the single-attempt rule the case is cancelled at its time limit | AI engineer (builder) |
| `fb392f6` | Public documentation pages for Gemini 3.5 Flash and structured output, read 30 November 2026 | `gemini-3.5-flash` is GA and lists `asia-south1`; the structured output page documents `responseMimeType` and `responseSchema` | AI engineer (builder) |
| | Live Gemini call, cost per call, web client, browser spec, `npm run test:ui`, acceptance step 6 | NOT RUN | |

- One full `npm test` run on the working tree failed `each account sees only its own lots, and only the contract fields` in `test/insights-planning.test.js`; the next full run and 25 runs of that file passed. The file sets a 50 ms section limit; the cause is not confirmed.
- F4.1, F4.2 and F4.10 are web work and are not built.
- The snapshot serves `latestPlan`, `models`, `delivery` and `planning`. The other five sections are stated as not connected. A section that turns ready without a builder in `SUMMARY_PARTS` is described as shown on the page, with no figures.
- Added beyond ADR-0017: every sentence needs a placeholder; connecting text is limited to ASCII letters, spaces, commas, full stops, colons and semicolons; the call has a 30 s limit (`summaryTimeoutMs`, proposed and not measured).
- Superseded by repair round 1: the word list and the connecting-character rules are replaced by fixed openers and joiners (ADR-0017). The 800-character phrase limit is now 975.
- A model figure is shown rounded to two decimals. An approved plan reads "a plan with simulated approval" for every account.
- Fact phrases stay within 800 characters with the longest values the test uses (ADR-0017 decision 2). An item code longer than 24 characters, or with other than letters, digits and hyphens, reads "the planned item". The longest real catalog code is UNVERIFIED.
- `config/arc.json` and `config/arc-models.json` keep their version strings.

Repair round 1 (independent QA: NO-GO, the word list accepted 100 of 116 wrong or unsafe sentences; independent re-check NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `5e17c8d` | `npm test` | 1595 tests, 1593 pass, 0 fail, 2 skip | AI engineer (builder) |
| `5e17c8d` | `npm run eval:offline` | 237 of 237 pass | AI engineer (builder) |
| `5e17c8d` | The 116 QA sentences, copied to `test/fixtures/page-summary-refused.js` | All refused for form, digit or sentence count; the same facts in an allowed sentence pass | AI engineer (builder) |
| `a833fd6`, `5e17c8d` | Single changes: start anchor removed, end anchor removed, case ignored, form check removed, joiner added, zero rule removed | Each made `test/arc-page-summary.test.js` fail; the end anchor only after `5e17c8d` | AI engineer (builder) |
| | Live Gemini call with the new prompt, share of replies that pass | NOT RUN | |

History and job card facts (branch `arc/ARC-FIN-integration`; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `e5f4d0c` | `node --test test/arc-page-summary.test.js test/tool-registry.test.js test/insights-*.test.js evals/numeric-fidelity.test.js` | 180 tests, 180 pass | AI engineer (builder), 30 November 2026 |
| `e5f4d0c`, working tree before commit | The two new builders removed; `test/arc-page-summary.test.js` and `evals/numeric-fidelity.test.js` run | 8 fail | AI engineer (builder) |
| | Full suites, other evals, browser tests, live Gemini call | NOT RUN (owner instruction: no full suites) | |

- History is one fact: first to last month with lots, lots and boxes, and the top main defect of the last such month with its share of lots; tied defects are counted. Months without lots are not mentioned.
- The job card fact gives pages and bytes of the latest approved card; the item code rule is the plan's.
- To stay within 975 characters and 1,200 with the longest connecting text, plan, setting, difference, model attribution and dispatch phrases were shortened ("modeled entered scrap", "modeled recommended scrap ... than entered", "recommended changes:", "cost lower by", "attribution on request", "dispatch not connected", "low confidence for" without "model warnings"). The wording needs review.
- The longest case measures 965 characters with 16 facts, so no room is left. Its history values are 9,996 lots and 9,99,99,991 boxes, its card 99 pages and 9,99,999 bytes; larger values are not covered. The code summary then shortens its longest sentence and a long Gemini reply is refused.
- Capacity, software checks and photo score still read "not connected"; ready data for them has no builder and will need room in the same budget.

Web part (F4.1, F4.2, F4.10 and rendering; independent QA NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `b2720aa` | `npm run build` in `web/` | Built | Frontend engineer (builder) |
| `b2720aa`, working tree before commit | `test/browser/ask-insights.spec.js` with the `web/src` change removed | 11 of 11 fail | Frontend engineer (builder) |
| `b2720aa`, working tree before commit | Same spec with one guard removed at a time: busy check, connected check, pending-press hold, double-click scrim rule | Each made one test fail | Frontend engineer (builder) |
| `b2720aa`, working tree before commit | Same spec, `--repeat-each=3` | 33 pass | Frontend engineer (builder) |
| `b2720aa`, working tree before commit | `ask-insights`, `home-insights`, `arc-shell`, `arc-screens`, `arc-theme` browser specs, port 4397, Chrome | 140 pass, 0 fail | Frontend engineer (builder) |
| `b2720aa`, working tree before commit | `node --test` on the five tests that read `web/src` | 52 pass, 0 fail | Frontend engineer (builder) |
| | Full `npm test`, full `npm run test:ui` (owner: at the batch milestone), a real phone, acceptance step 6 | NOT RUN | |

- `openArcWith(actionId, asked)` comes from `Frame.tsx`. The button reads the Arc session first and sends only when Arc is connected and no turn was running at the press.
- A second click of a double click on the dimmed backdrop no longer closes Arc.
- Past work names the stored turn "Ask Insights". No "Generated by Gemini" tag is shown (ARC-M6-23).
- Closing Arc returns focus to the Arc launcher, as before, not to Ask Insights.

### ARC-FIN-GEM-01 Limits and pitch reserve (P0)
- Goal: protect the pitch path within budget.
- Acceptance criteria: F7.1, F7.2. Re-measure cost per call including summary and photo before the cap changes; check the reserve window against the 02:30 Singapore day reset. The limit schema holds one day cost cap and no date range, so the end of the 3 to 5 December cap is a second recorded change.
- Files: `src/gemini-budget-config.js`, `src/google-cloud/firestore-budget-store.js`, `src/pitch-claim.js`, `src/service-ports.js`; new record under `docs/arc/delivery/changes/`
- Depends on: ACC-01, SUM-01, PHO-02; F-Q2, F-Q4; REL-02.
- Owner role: AI engineer (lane E), release manager.
- Test plan: `test/gemini-budget-config.test.js`, `test/firestore-budget-store.test.js`, `test/gemini-cost-cap-overshoot.test.js`, `test/pitch-claim.test.js`; counter read-back on preview.
- Rollback: Move traffic to the prior revision with the prior limits.

Results (code and proposed limits on `arc/ARC-FIN-GEM-01-limits`; not applied, not independently tested)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `8c2ab57` | `node --test` on `test/gemini-budget-config`, `firestore-budget-store`, `gemini-cost-cap-overshoot`, `pitch-claim`, `gemini-budget-wiring`, `gemini-budget-status`, `gemini-session-limits-http`, `session-admission`, `session-limits-http`, `google-full-access` and `evals/failure-handling.test.js` | 153 of 153 passed | AI engineer |
| `8c2ab57` | The config, budget store and failure-handling tests with `src/` at `966c65a` | 6 new cases failed, 64 passed | AI engineer |
| `77a50b9` | The same files without `google-full-access` and the eval | 88 of 88 passed | AI engineer |
| `d41340f` | Both proposed JSON values through `readGeminiBudgetConfig` | This code: both configured. `966c65a`: 3 to 5 December invalid, restore configured. `d67dc57`: both invalid | AI engineer |

Limits, arithmetic, restore step and rollback: `../changes/2026-11-30-finals-gemini-limits.md` (NOT RUN). `src/service-ports.js` and `src/pitch-claim.js` needed no change.

NOT RUN: cost per call measured again with summary and photo, counter read-back on preview, any cloud change, `npm test`, web build, browser tests. Owner values needed: `costShareInr` 230, the reserve window, photo uploads 5, presenter accounts, removal of `reserve` at restore.


### ARC-FIN-GEM-02 Preflight and runbook (P0)
- Goal: a preflight that works with Google sign-in and a demo runbook.
- Acceptance criteria: F7.5, F7.6; replace the stale acceptance script in `docs/arc/delivery/00-plan.md` section 5.6.
- Files: `tools/release-preflight.mjs`, new `docs/arc/delivery/demo-runbook.md`, `docs/arc/delivery/00-plan.md`
- Depends on: REL-02.
- Owner role: Release manager (lane F).
- Test plan: Preflight run signed out and signed in (acceptance step 1); no cookie value in output or repository.
- Rollback: Records and a local tool; revert the commit.

Results (built and tested offline on 30 November 2026; preflight against a deployed revision NOT RUN; independent review NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `a8dc216` content (run before the commits) | `node --test test/release-preflight.test.js test/release-config-files.test.js test/release-snapshot-tool.test.js` | 25 tests: 25 pass, 0 fail, 0 skipped | Release manager |
| `c9b652e` | `node scripts/quality/check.mjs tree` | Passed | Release manager |
| | `npm test`, `npm run eval:offline`, web build, browser tests | NOT RUN: left to the batch milestone | |
| | Preflight signed out and signed in against a revision, including the live counter read with `--budget` | NOT RUN: no cloud or live call in this ticket | |
| `723b83f` | `demo-runbook.md` fallbacks, forced fallback, rollback | NOT RUN | |
| `b2c19a4` | `changes/2026-12-finals-release.md` | Written; every item NOT RUN, costs not checked | |

Behaviour to know:

- Exit 1 on a failed check; 2 with `--require-all` when a check is NOT RUN; otherwise 0.
- The preflight no longer opens a demo session, uses a gcloud identity token or reads `gemini_daily_usage`.
- The cookie file must be outside any git repository with mode 600. Its value is sent only to `BASE` over https (or loopback) and is not printed or written.
- `--order-upload` defaults to on and needs the code on `arc/ARC-FIN-batch2` (`runtimeAvailability.orderUploadOpen`).
- The Insights check uses this commit's contract, so run the tool from the release commit. `not_connected` sections are listed and do not fail; revisit when INS-06 and INS-09 merge.
- Lot revision and approve-guard flags are not in `/api/status` and are not checked.

### ARC-FIN-GEM-03 Vertex time-outs (P0)
- Goal: no call waits without limit.
- Acceptance criteria: F7.3.
- Files: `src/google-cloud/vertex-gemini-client.js`, `config/arc-models.json`, `src/arc-model-settings.js`
- Depends on: SUM-01; rehearsal timings.
- Owner role: AI engineer (lane E).
- Test plan: New cases beside `test/gemini-transient-retry.test.js` and `test/gemini-request-settings.test.js`; `evals/failure-handling.test.js`.
- Rollback: Move traffic to the prior revision.

Results (code on `arc/ARC-FIN-GEM-01-limits`; time-out values are proposals, not independently tested)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| `a71d54d` | `node --test` on the 29 test and eval files that use the Vertex client, model settings or Arc turn fixtures, with `release-config-files` | 516 of 516 passed | AI engineer |
| `77a50b9` | `test/gemini-request-settings`, `test/gemini-transient-retry` and `evals/failure-handling` with the client, settings loader and config at `d41340f` | 2, 1 and 3 new cases failed on their time limit, and 2 more settings cases failed on assertions | AI engineer |
| `77a50b9` | The same three files on this code | 63 of 63 passed | AI engineer |
| `77a50b9` | `npm run eval:offline` | 241 of 241 passed; failure-handling 38 of 38 | AI engineer |

`timeoutMs` in `config/arc-models.json`, proposed, none measured: router 15000, writer 20000, explanation 25000 (asked twice at most, inside the 60 s route), agent 30000, summary 30000 (equal to `summaryTimeoutMs` in `config/arc.json`, held by a test), extraction 40000, photo 40000. The limit applies to each request, from the token read to the end of the response body. A time-out is not retried. A retried 429 or 503 starts a new limit.

Open: set the values from rehearsal timings. The 60 s route limit also covers the work before the Gemini call, so a slow upload or BigQuery read can still reach it first. A timed-out request reports no usage, so its cost is not added to the day counter. NOT RUN: rehearsal timings, live calls, `npm test`, web build, browser tests.


### ARC-FIN-GEM-04 Reuse of stored results (P0)
- Goal: a repeated summary or photo request costs nothing.
- Acceptance criteria: F7.4 and F4.9.
- Files: `src/google-cloud/defect-diagnosis-service.js`, `src/google-cloud/approved-photo-service.js`, `src/arc/turn-runner.js`, new store under `src/google-cloud/`
- Depends on: SUM-01, PHO-02.
- Owner role: AI and backend engineers (lane E).
- Test plan: New reuse tests: same account and input, other account, changed input, original time, budget counter unchanged.
- Rollback: Move traffic to the prior revision. Disable any new TTL policy.

Results (NOT RUN)

| Commit | Command or check | Observed result | Run by |
|---|---|---|---|
| | NOT RUN | | |

### ARC-FIN-ORD-01 Uploaded purchase orders (P0)

- Goal: a signed-in account uploads a PDF or JPEG purchase order, Gemini reads it, and a catalog item can be planned and approved (ADR-0020).
- Owner: backend and frontend engineers. Depends on PHO-02 (daily upload limit, `uploads/` lifecycle rule).
- Acceptance:
  1. With the gate closed, a file outside the samples is refused before any charge, as before.
  2. With the gate open, the owner reads an uploaded order; it is counted once against the shared daily limit before storage or Gemini; the next upload over the limit gets a 429 that says when to retry.
  3. A missing `TEST-` order ID is refused before the order is counted.
  4. The file is stored under `uploads/<account>/<date>/` and no response names it.
  5. An uploaded order cannot be planned without its owner's stored review.
  6. An item outside the catalog stops at review.
  7. Text in an uploaded file changes no tool, approval or figure.
- Test plan: command and service tests with a fake store and a recorded model reply; an injection case in `evals/po-injection.test.js`; browser tests for both gate states; after deployment, one real PDF and one phone photo of an order read live (needs the release owner).

Status 30 November 2026: built, gate closed. Affected unit tests, `npm run eval:offline` (238 pass) and four browser files (185 pass) were run; full suites NOT RUN until the batch milestone. Services run live from a developer machine on 30 November (changes/2026-11-30-live-upload-check.md). On a deployment, and with a phone photo: NOT RUN. To open the gate the release sets `USTAAD_ENABLE_ORDER_UPLOAD=true`.

### ARC-FIN-PHO-03 Approved photo results (P1)

Inspection, 30 November 2026: the ten photos were downloaded at their pinned generations; size and SHA-256 matched the registry for all ten; no EXIF data in the first 64 KB; no people seen at reduced size. Third-party brands are readable on the boxes in photos 1, 2, 7, 8 and 9, and other firms' goods appear behind the boxes in photos 3, 5, 6, 8 and 10. Photo 2 has a handwritten number and photo 8 a web address. Small print was not read at full size. The owner accepted showing them as they are; Om's confirmation that no customer confidentiality agreement covers them is open.

Label check, 30 November 2026: the classification service was run from a developer machine against Vertex AI (`gemini-3.5-flash`), three times over the ten photos for each variant. These runs are not on the deployed product path and are not the release record.

| Variant | Matched, of 30 | Result |
|---|---|---|
| Current prompt `photo/v1` and settings | 21 | Photos 1, 4 to 7, 9 and 10 matched in every run; 2, 3 and 8 matched in none |
| Draft prompt with fuller definitions of each defect | 7 | Rejected |
| Current prompt, thinking level HIGH | 20 | Rejected |

No prompt or setting was changed. Ten matches of ten (QA-06) is BLOCKED: the owner reported that the domain expert confirmed the labels of photos 2 (crack), 3 (crushed) and 8 (print). The model reads photo 8 as delamination and photo 3 as no defect. Next step: the domain expert describes what shows each defect in those three photos, or the product keeps 7 of 10.

Release record: `tools/record-photo-accuracy.mjs` writes `config/photo-accuracy.json` from the deployed revision (ADR-0019). Tool tests pass; the live run is NOT RUN.


### ARC-FIN-QA07 Arc answers (P0)

Part 1, 30 November 2026 (ledger V3, V8):
- Router prompt `router/v2` says what each function answers, so questions about the plant's data are no longer refused as off topic.
- A new reply, `reply_not_recorded`, says what is missing for measured savings, forecasts and plant sensor readings (`config/arc-scope.json`, `arc-scope-v2`). The text is fixed in the config and holds no figure.
- List steps say what to do next instead of "Arc finished the requested steps."; a defect history answer states the average rate.

Live routing check, 30 November 2026, from a developer machine with the router role, 21 questions three times each: 63 calls, 57 returned a function and all 57 were the expected one; 6 failed. A follow-up on four of those questions showed Vertex 429 (resource exhausted). The check ran without the app's retry. "What savings does the model estimate?" went to the not-recorded reply (measured savings or forecast). Not covered: the deployed Arc turn, response times against spec 3.5.

Open: AR-20, AR-34, AR-41, AR-46.

### ARC-FIN-SEC Security review repairs (P0)
- Goal: close the review findings M1 to M3, L1 and L2 on integration `2c0304a`.
- Depends on: INS-04, INS-05, INS-07, GEM-01, GEM-02.
- Rollback: Revert the commit; for a deployed change, move traffic to the prior revision.

Results (branch `arc/ARC-FIN-SEC-fixes`; re-review NOT RUN; no cloud call)

| Commit | Finding and change | Run by |
|---|---|---|
| `54dac89` | M1: monthly history and attribution share the read in flight per key and keep a failure 30 s. One caller's abort does not fail the others; the shared read has its own 60 s limit. Attribution takes from the account query limit only when it starts a read; exempt accounts are not counted | Backend engineer |
| `9fd0f9f` | M1: an unreadable job card is not read again for 30 s; the read no longer ends with the page section's deadline | Backend engineer |
| `1d3b996` | M2: calls in flight are about 2 x `minuteLimit`; proposed `costShareInr` 280, replacing the 230 under GEM-01; public part 520 INR | Backend engineer |
| `f53b560` | M3: timed-out calls add nothing to the rupee counter; a billing budget alert is required | Backend engineer |
| `779ceda` | L1: `!config` removed from `.dockerignore` | Backend engineer |
| `2e5f181` | L2: the preflight accepts only the public origin, `momentum` run.app and tag URLs, and this machine; a failed public check skips the signed-in checks | Backend engineer |

| Commit | Command or check | Observed result |
|---|---|---|
| `2e5f181` | `node --test` on `account-query-limit`, `insights-*`, `job-card-service`, `arc-page-summary`, `risk-evidence-service`, `model-version-*`, `gemini-cost-cap-overshoot`, `firestore-budget-store`, `gemini-budget-config`, `release-*`, `container-build-context` | 253 of 253 passed |
| before `54dac89` | The history, attribution and job-card tests with tracked `src/` changes removed | 6 new or changed cases failed |
| before `779ceda` | The preflight and release config tests with `.dockerignore` and `tools/` reverted | 3 new cases failed |

- The new minute-boundary test records the existing behaviour. M2 changed no code path, so it passes before and after.
- Changed assertions: failures were required to be uncached and are now kept 30 s (history, attribution, job card). The preflight request-error test uses a local target, because other hosts are now refused.
- Open (owner): `costShareInr` 280; billing alert amount and recipients. At maximum explanation output (7.84 INR before input) 120 calls cost 941.21 INR, above the 800 INR cap.
- NOT RUN: `npm test`, `npm run eval:offline`, web build, browser tests, Docker image build.

### ARC-FIN-QA11 Layout and accessibility (P2)

Part 1, 30 November 2026, measured by `test/browser/layout-contrast.spec.js` on 12 pages, dark and light, at 1280x720, 834x1112 and 375x812, with the local server and no lot data:
- V13: no page scrolls sideways. States with lot data were not measured.
- CT-01: three muted-text pairs were below 4.5:1. `--dim` in `web/public/arc-tokens.css` is now `#7D8792` (dark, from `#7B8590`) and `#5C6772` (light, from `#66717C`); the design source keeps the old values. Text over images, gradients and translucent layers is not measured.
- V14: not a fault. With the phone menu open, every link has its name.

Open: F36, SE-02, V15, the landing stamp overlap, ARC-QA-04 leftovers and the two intermittent tests.

30 November 2026, AR-34, AR-41 and F36: typed conditions and settings are kept when the Arc panel is closed and reopened (until the page reloads or they are confirmed); a page link inside Arc closes the panel; the phone menu closes on a tap outside it and on any of its links. Three new browser tests failed without the change and pass with it; `arc-shell`, `arc-screens` and `ask-insights` 104 passed.

30 November 2026, SE-02 and V15: a request refused with `AUTHENTICATION_REQUIRED` or `INVALID_AUTHENTICATION` sends the browser to `/login` (an ended demo session does not). The Plant Explorer defect list, which changed nothing, is removed; the Insights link stays. Browser files `explorer-photo`, `arc-shell`, `arc-screens`, `new-lot`, `ask-insights` and `home-insights`: 251 passed. Not checked against a live Google session.

### ARC-FIN-V19 Arc response times (P2)

Measured 30 November 2026 from a developer machine against live Vertex AI, one call at a time. These are not task-run records of a deployed app, so they do not confirm the targets in spec 3.5 (still proposed).

| Step | Successful runs | p50 | p95 | Slowest | Target p50 / p95 |
|---|---|---|---|---|---|
| Router call (no app retry; 6 of 63 failed) | 57 | 1.3 s | 4.8 s | 12.5 s | 2 s / 4 s |
| Order read, with upload and catalog match | 20 | 7.4 s | 10.0 s | 12.3 s | 8 s / 15 s |
| Photo diagnosis, with upload | 20 | 6.3 s | 9.0 s | 13.6 s | 6 s / 10 s |

Router p95 and photo p50 are over their targets. Each role now has a time limit (ARC-FIN-GEM-03). No code change here. NOT MEASURED: first visible event, explanation, answer writer, `plan_lot`, a typed data question end to end; they need a deployment.

### ARC-FIN-QA12 Checks not run before (P1 to P3)

30 November 2026, at `5716aa6`: an independent tester reproduced 28 findings, found 24 gone and left COLD-01, LOAD-01 and SLOW-01 NOT RUN (they need a deployment). The full table is kept with the audit records.

Fixed: F09, F16, F20, F22, F23, F24, F26, F28, F30, F31, F37, F42, F43, SR-10, SR-11c, SR-16, B16, B18, C03, D01, D02, D03. B16: the New Lot card now shows the same limits line as Arc, and the approval checkbox keeps "I reviewed the settings and limits on this card."

Not changed: B02 (`/classic` is kept for the offline backup, owner decision); B03 (the approval line shows no demo wording, ARC-M6-21); C02 (needs the domain expert); C04, C05 (wording variants, no change); F40 (removing or rewiring Revise is a design change).

Skipped by owner decision, 30 November: the landing stamp overlap, ARC-QA-04 leftovers and the two intermittent tests.

After the fixes: `npm test` 1690 tests, 1688 pass, 2 skipped; evals 242 of 242; web and site builds ok; browser 337 passed. Of the fixes, F09, F20, F24, F26, F28, F30, F31, F37, F42, F43, SR-11c and SR-16 have no new test.

### ARC-FIN-B2-REVIEW Batch 2 review and test, 1 December 2026

An independent code review and an independent test of `3c1282b` both returned conditional go. The test re-ran every suite with the same counts as above.

Fixed after them: an unconfirmed typed value no longer shows on a later Arc card; a failed status check keeps a running approval pending; a first plan whose inputs changed keeps its lot ID; a discarded or second failed plan no longer shows an older partial result; the review tick is cleared when a failed approval re-reads the card; phone messages are on screen; New Lot shows the limits line; the upload gate requires Google sign-in and counts an order separately from a photo; Explorer skips a replaced or unreadable tab plan; the trace read returns to sign-in; the live listener and stream retries are tidied; a modified click on an Arc link leaves Arc open; Recovery says when its comparison is out of date.

Owner decision, 1 December (operator card): while a newer revision waits for approval, the approved card shows no settings and says to check with the supervisor.

After the fixes: `npm test` 1691 tests, 1689 pass, 2 skipped; evals 243 of 243; web build ok; browser 340 passed (two untracked probe files left by the tester were not run). Five new tests were confirmed to fail without the fixes. These fixes were not reviewed again independently.

Not changed: "Nothing was stored" on a blocked order is said even if removing the file failed; an identity-provider error during a session check sends the browser to sign-in; the planned limit counts an attempt whose result is discarded. NOT RUN: anything on a deployment, a live Google session, a phone.


### ARC-FIN-B2-FOLLOW Follow-up to batch 2, 1 December 2026

Owner decisions: the two minor open items are fixed, and Arc's Revise, which changed nothing, is a link to the New Lot pages ("Revise in New Lot"). The link opens the Order step with the lot this tab holds; it does not carry Arc's lot across.

- A blocked order no longer says "Nothing was stored", which was not certain.
- A session check that cannot reach the identity provider answers 503 `IDENTITY_PROVIDER_UNAVAILABLE` for API calls and no longer sends the browser to sign-in from them. Opening a page in that state still goes to the sign-in page.

On `b64c778` plus these changes: `npm test` 1711 tests, 1709 pass, 2 skipped; evals 243 of 243; web build ok; browser 344 passed. Not reviewed independently. Not checked against a live identity provider.

### Gate repair round 1, code (1 December)

Repaired: the photo record tool sends the session cookie only to this project's hosts and writes nothing when the photo route does not answer (security S2); a saved lot is dropped when the sign-in has ended (S4); a failed public key download answers 503 and keeps the session; an approval still being recorded keeps the revision APPROVING; Arc no longer says no lot is in progress before it has read the session; a stale comment removed.

Not repaired: a refused or repeated order upload still writes a new storage object (S1), and an uploaded order photo keeps its metadata (S5). Order upload stays off (`USTAAD_ENABLE_ORDER_UPLOAD` unset) until both are fixed. Ask Insights after a failed session check still opens Arc without a message.

| Check | Result |
|---|---|
| `node --test` on user session, approve guard, job card, photo record, preflight and page summary tests | 136 tests; one assertion on the old test host corrected, then the photo record file passed |
| `npm --prefix web run build` | Exit 0 |
| Browser specs `new-lot`, `arc-screens`, `arc-shell`, Chrome | 139 passed |
| Independent re-check | NOT RUN: the agents reached their weekly limit, so these repairs were made and checked by the delivery lead |

Owner statements of 1 December, relayed by the QA-hardening session: all ten approved photos stay and the score stays at 7 of 10; no customer confidentiality agreement covers the brands visible in them (closes the open point in ARC-FIN-PHO-03); any release goes to a preview URL before production.

### ARC-FIN-LIM-01 Finals limits and spend ceiling (P0)

- Goal: no stop on a Momentum limit during 3 to 5 December, with spend of at most 20,000 INR of the credits.
- Owner decision, 1 December 2026; the values, arithmetic, order of changes and rollback are in `../changes/2026-11-30-finals-gemini-limits.md`. Replaces the proposed values of GEM-01.
- Done: `config/account-limits.json` 300 an hour and 2,000 a day. All four limit settings parse as configured.
- NOT RUN: applying any setting, a load check on preview, cost per call measured again. Open: presenter accounts; Vertex quota request; spend already used before 1 December.


### ARC-FIN-ORD-02 Upload security findings S1 and S5 (P0)

1 December 2026. S1: an uploaded order is named from its content and kept, so a refused or repeated upload writes no further object. S5: an uploaded order JPEG is rebuilt without its metadata before it is stored or sent. Checked live with Vertex AI and Cloud Storage from a developer machine: four reads, one of a turned copy twice, all read correctly, with one object per file. A turned camera photo without a turned pixel grid was not tried from a real phone. PDF metadata is kept. After review by the release session, the release may set `USTAAD_ENABLE_ORDER_UPLOAD=true`.

Delivery lead review of `f083b4e` and `7aa8b9b` (1 December): merged. An uploaded order is named from account, day and content hash, an existing object is reused and uploads are not discarded; an uploaded JPEG is rebuilt before storage and Gemini while the review keeps the original digest. Remaining: a repeated upload still sends its bytes to storage, which refuses the write; a PDF keeps its own metadata. Not an independent security re-check.
