# Momentum finals: Insights, Gemini reliability and full access

Written 30 November 2026 (IST). Freeze: 2 December, 23:59. Finals: 3 to 5 December, pitch 4 December.

## 0. Working protocol (applies to every session and agent, every time)

The first action after approval is to save this section as `docs/arc/delivery/WORKING-PROTOCOL.md`, link it from `CLAUDE.md`, and add it to the assistant's project memory. Every agent brief includes it. It adds to `CLAUDE.md`; it replaces nothing in it.

**Evidence**
1. Read the code, schema, query or live setting before stating or changing anything. Cite `file:line`, a command and its output, a job ID or a stored record.
2. Anything not checked is written as UNVERIFIED. A test not run is NOT RUN. A blocked item is BLOCKED with the reason.
3. No assumed figures, formulas, thresholds or behaviour. A missing basis becomes a question to the owner, and the card shows what is missing.
4. Every number on screen or in Arc comes from code or SQL and traces to a stored record, query or test run. Gemini never supplies a number.
5. Keep labels distinct: modeled, estimated, entered, measured, software test. A passing test is not plant validation.
6. A claim of "done" names the commit, the commands run and the observed result. The verification auditor re-checks it.
7. Plan citations are starting points. Re-read them on the base commit before editing, because the code has moved since they were collected.

**Craft**
- Code reads like the surrounding code. Comments explain why. No filler, hype, emoji, AI wording, co-author trailers or generated-by lines in code, UI, docs, commits or pull requests.
- Hooks and CI are never bypassed. No test is weakened or skipped to pass; a changed assertion states the requirement that changed it.
- One logical change per commit, on a ticket branch, with tests that fail when the behaviour breaks.
- A builder never reviews their own work. At most three repair rounds per failure, then record the blocker and ask.
- Nobody edits a worktree another session is writing in.

## 1. Context

Findings from the read-only checks on 29 and 30 November:
- Production serves `d67dc57` (`origin/v3`). The newest work is local only: `arc/ARC-QA-release` (`a6e4ef4`, 29 commits ahead) and `arc/ARC-QA-05-claims` (`1fc7b76`).
- `momentum-wt/qa-05` held 34 uncommitted files, last written 01:32 IST on 30 November. Another session is active there.
- Insights: `/impact/summary` returns 503 live; several cards are placeholders; the low-confidence warning is missing for accounts with no lots.
- Google sign-in disables impact, metrics, conditions, history, photos and similar runs (`src/service-ports.js:557-677`). No pushed change removes this.
- Gemini: the live revision lacks the capacity retry (12 of 136 calls refused on 29 November, ADR-0012); pitch reserve accounts are not set; the rupee cap does not cover the reserve.

Outcome: every Insights card shows real, traceable figures; Ask Insights gives a checked 5 to 10 sentence summary through Arc; every signed-in Google user has every feature; the pitch path is protected against Gemini failure and tested end to end.

## 2. Owner decisions (record in the STATUS decision log)

| Decision | Source |
|---|---|
| The owner authorizes new branches from `v3` plus the QA work, merges, and preview and production deploys from this machine. Supersedes the two-machine rule. `arc/main` is not used | 30 Nov |
| Every verified Google account is allowed, any domain. No feature is blocked by sign-in mode. Includes shared modeled history and the real item catalog values that Arc metrics return | 30 Nov |
| Lots, jobs, uploads and conversations stay private to their account. Final approval stays human, with checkbox and revision check | Product rule |
| Insights lot cards show the latest stored planned lot of the signed-in user | 29 Nov |
| The existing Ask Insights button stays, opens Arc and summarizes the page | 29 Nov |
| Defect chart shows main-defect share. No synthetic generator and no invented plant data | 30 Nov |
| The ten approved photos are shown individually; owner confirms permission to display them. Upload works with Gemini | 30 Nov |
| Gemini day cap ₹800 for 3 to 5 December, re-measured before applying | 30 Nov |
| **Nothing is cut without the owner's decision.** At each checkpoint, report status and ask | 30 Nov |
| No tags or caption badges on screen (existing decision, 27 Nov) | Existing |

Defaults, stated so they can be changed: uploaded photos are deleted after 30 days (changed by the founders on 30 November); month totals from the held-out impact run leave Insights (the route stays); the real-orders refusal and sample-order allowlist stay, because they bind every user and are not sign-in limits.

## 3. Open questions that block one ticket each

1. **Capacity (INS-09).** Printing hours need the statement "one printed sheet is one box blank" confirmed by someone who knows the line. No basis was found for single facer or other stage formulas. Until confirmed, no hours are shown for that stage, and I ask before treating the card as complete.
2. **Presenter accounts (GEM-01).** Two or three Google emails, supplied at deployment and never committed.

## 4. Architecture decisions (ADR-0014 to ADR-0019)

**Latest lot.** New Firestore `account_plans/{sessionId}`, written inside the `makeCurrent` transaction (`src/google-cloud/firestore-lot-store.js:283`): up to 20 entries with lot, job, `plannedAt` (revision creation time), quantity, baseline and recommended levers, scrap and cost, saving, changes, due date. Status is read from `lot_revisions`. Rejected: the live list (ordered by update time, publish failures are swallowed), a `lot_heads` query, new fields on strict stored schemas (breaks rollback). Limit: lots planned before release are not indexed.

**One snapshot for page and Arc.** `src/insights/snapshot.js` builds every section; `GET /insights/page` and the Arc summary both call it. Each section is `ready`, `empty` or `unavailable`, so one failure does not blank the page.

**Summary that cannot misstate numbers.** Code builds facts as phrases binding label, value and unit. Gemini orders them and writes connecting words with placeholders only. A checker rejects digits, number words, comparison, negation, causal, measured or verdict words outside placeholders, wrong-card placeholders, fewer than 5 or more than 10 sentences, and text over 1,200 characters (`src/state-schemas.js:242`). Any failure shows a code-written summary of 5 to 10 sentences. Rejected: free writer text with number matching, since a correct number can sit on the wrong label.

**Release evidence.** `config/release-checks.json` and `config/photo-accuracy.json`, written only by tools from real runs, naming the tested commit. Missing or mismatched version shows "not connected". Both files are added to `.dockerignore` and `tools/prepare-release-snapshot.py`.

**Planning and capacity.** Deterministic: sort by due date (missing last), then planned time; late when the due date is before today in Asia/Kolkata.

| Stage | Shown |
|---|---|
| Printing | `quantity / printSpeedSpm / 60` run hours, only after question 1; none without ink |
| Drying | Planned `dryingHours`, stated as duration, not machine or labour time |
| All others | No hours; "no supported formula yet" |
| Operator hours | Shown as entered, no utilisation figure |

**Photos and uploads.** Images served after generation and SHA-256 checks, metadata stripped; classification sends bytes inline so the label folder name is never sent to the model. Uploads: structure validation and metadata removal in `src/photo-sanitize.js`, canvas re-encode in the browser, per-account private prefix, daily limit, retention rule. Rejected for the freeze: adding a native image library.

## 5. Tickets

Ticket file: `docs/arc/delivery/tickets/ARC-FIN-finals.md`. Each ticket records AC, tests run, results and rollback.

### M0 Base and records
- **REL-00** (release, BA, PM, architects). Wait for the qa-05 session to commit; if it has stopped, review its diff and commit it as ARC-QA-05 with the owner informed. Cut `arc/ARC-FIN-integration` from that commit. Write requirements, spec, ADRs, tickets and decision log. Push branches after the reference-material check.
- **REL-02** Read-only cloud inventory: serving revision, environment names, auth mode, plant ID, bucket access and lifecycle, TTL policies, IAM, Firebase domains.
- **REL-01** Release R1 (existing QA work only) to a no-traffic tag, check PO1 in New Lot and Arc with two accounts, then traffic. R1 becomes the safe rollback target (ADR-0013). Keep `d67dc57`.

### M1 Access and safety
- **ACC-01** Full access. Remove sign-in and demo-mode conditions (`src/service-ports.js:566-677`, `index.mjs:1082,1209`), the domain check (`src/user-session-auth.js:9,43`) and the reserve email restriction (`src/pitch-claim.js`); enable metrics including catalog; check ownership on photo `lotId`; restore wording, README and landing page. AC: every port available and every route 200 for a Google user with flags on; another account gets 404 on jobs, cards, lots, turns and uploads; Arc cannot approve. Tests: `test/google-full-access.test.js` matrix, sign-in tests, approval-bypass eval. Time all five samples with history evidence on against the 60 s limit.
- **ACC-02** Per-account rate limit (today IP only, `index.mjs:206-216`), tighter limit and bounded cache for BigQuery routes, byte caps kept. Tests: `test/rate-limit-http.test.js`, `test/insights-query-cost.test.js`.
- **PHO-01** Ten photos. `approved-photo-service.js` image method and inline classification, `src/photo-routes.js`, `PhotoDiagnosis.tsx`, remove the stand-in specimen. Inspect all ten for people and branding and record it. AC: ten distinct verified images; expected labels and object names never reach the client; Run classifies the selected photo.
- **PHO-02** Upload with Gemini (the "Other photo" button exists). Sanitize before storage and before any charge; remove the storage URI from responses; filter model text; daily admission limit. Tests: `test/photo-sanitize.test.js`, `test/defect-diagnosis-service.test.js`, `evals/photo-injection.test.js` (six or more synthetic cases), live injection run recorded separately.

### M2 Insights (every card on the current page)
Split `web/src/pages/insights/Sections.tsx` into one file per card first.

| Ticket | Card | Source and rule | Main tests |
|---|---|---|---|
| INS-01 | (data) | Plan index and due date captured at planning from the order review (kept only 24 h) | `account-plan-index`, lot store, Arc parity |
| INS-02 | Quantity, scrap, saving, changed settings, entered vs recommended bars, settings card | Latest plan; empty state for new accounts; equals `GET /jobs/:id` | `insights-page-http`, browser spec with two accounts |
| INS-03 | Low-confidence warning, Home too | `modelUse` from `/api/status`, not stored lots | browser spec with no lots |
| INS-04 | What moved the estimate | `GET /insights/attribution`, owned job, BigQuery only, zero Gemini calls, cached | `insights-attribution-http` |
| INS-05 | Defect intelligence, throughput | `sql/insights/monthly_history.sql` on `prepagent.lots`: lots, boxes, main-defect counts by month. May to Sep have data; Oct and Nov say no modeled lots. Titles say modeled. Throughput shows months, a recorded change from the weekday sketch | `insights-history-service`, one read-only reconciliation with job ID |
| INS-06 | Software checks, photo score | Real suite counts and date; live run of ten photos on the product path, failures counted; correct README line 68 | `release-evidence`, `release-config-files` |
| INS-07 | Approved job card | Bytes and page count read from the stored PDF of the latest approved plan | `job-card-service` |
| INS-08 | Delivery timeline, production planning | Due (read from order), planned, approved, days remaining, late flag; dispatch not connected. Sample orders are dated October 2026 and will truthfully show past due | `insights-planning`, ties, missing dates, day boundary |
| INS-09 | Capacity | Section 4 table; entered hours in `account_capacity/{sid}` via `PUT /insights/capacity` | `insights-capacity` |

Static cards (reading notes, schematic, measured savings, plant trial list) are checked against the design and current wording rules. Retired pass levels and old design figures are not restored.

### M3 Arc and Gemini
- **SUM-01** Ask Insights. Action `summarize_insights` (`config/arc.json`), code-only tool, `summary` model role and `prompts/summary/v1`, checker in `answer-checks.js`, composer branch in `turn-runner.js`, `openArcWith` context from `Frame.tsx` replacing the DOM click in `Insights.tsx:13-15`. AC: covers every card including empty ones; if Arc is busy it only opens; falls back on cap, error, block or failed check. Tests: `arc-page-summary` with adversarial outputs, tool registry, numeric fidelity eval, browser spec.
- **GEM-01** Limits: ₹800 cap for 3 to 5 December, reserve accounts, presenter exempt from the shared minute limit, rupee share held for the reserve. Re-measure cost per call including summary and photo.
- **GEM-02** Fix `tools/release-preflight.mjs` for Google sign-in (cookie file outside the repo, never printed; unauthenticated checks otherwise marked NOT RUN); write `demo-runbook.md`; replace the stale acceptance script in `00-plan.md` section 5.6.
- **GEM-03** Per-role Vertex timeout (none today), values set from rehearsal timings.
- **GEM-04** Reuse stored summary and photo results by account and input hash, with original time.

## 6. Team, order and checkpoints

The main session is delivery lead: it briefs role agents from `.claude/agents/`, merges and keeps STATUS. Order: BA, PM, architects, tech lead, engineers, QA per ticket, eight independent reviewers, release manager.

| Lane (own worktree) | Tickets | Owns |
|---|---|---|
| A | ACC | `service-ports.js`, `index.mjs` (only writer; other lanes send registrations) |
| B | PHO | photo services and page |
| C | INS-01, 02, 04, 05, 07 | `src/insights/`, lot store |
| D | INS-02, 03, 08, 09 | Insights web files |
| E | SUM, GEM-01, 03, 04 | `src/arc/`, budget store, prompts |
| F | REL, GEM-02, INS-06 | tools, allowlists, records |

Order: REL-00, REL-02, REL-01; then ACC-01 before PHO; INS-01 before INS-02; INS-02 before the other cards and SUM-01; INS-06 last, on the final code.

| IST | Checkpoint (report status; any slip becomes a question, never a silent cut) |
|---|---|
| 30 Nov 18:00 | Base ready, ADRs and data contracts frozen |
| 1 Dec 14:00 | R1 live; access, photos and plan index merged |
| 1 Dec 20:00 | State of every ticket; options if capacity, planning or reuse are behind |
| 2 Dec 08:00 | Code complete; review gate starts |
| 2 Dec 18:00 | Preview acceptance and rehearsal done; go or no-go |
| 2 Dec 23:59 | Production verified; freeze |

This is a large scope for the time. If checkpoints slip, the protection order to recommend is: access, photos, latest-lot cards, summary, Gemini reliability, remaining cards.

## 7. Testing and review

- Per ticket: unit and route tests named above, then `npm test`, `npm run eval:offline`, `cd web && npm run build`, `npm run test:ui`. CI does not run browser tests, so they are run and recorded here.
- QA agent independent of the builder; checks that new tests fail when the behaviour is broken.
- Every card compared by hand against its record or query, in light and dark themes and at phone width.
- Gate: code, QA lead, security, AI evals, compliance, copy editor, responsible AI, verification auditor. Verdict in `reviews/FINALS-review.md`. NO-GO blocks release.

## 8. Preview acceptance (record PASS, FAIL or NOT RUN in `reviews/acceptance-2026-12-02.md`)

The preview writes to production stores: use dedicated accounts and sample orders.
1. Preflight, signed out and signed in; a non-gmail Google account signs in.
2. New account: empty states, Crack warning, no errors.
3. PO1 in New Lot, second lot in Arc; cards follow the newest; approving the older one changes nothing.
4. Cards match the stored job; stale approval refused; PDF bytes and pages match the download.
5. All five samples plan within limits.
6. Ask Insights checked number by number; forced fallback also 5 to 10 sentences.
7. Ten photos distinct and diagnosed; upload with location metadata, stored object has none; bad file refused without a charge.
8. A second account cannot read the first account's records.
9. Attribution creates no Gemini reservation.
10. Planning and capacity verified by hand.
11. Rollback drill: records created on R2 open and download on R1. Failure blocks release.

## 9. Cloud changes and rollback

Each gets a record in `docs/arc/delivery/changes/` (command, reason, cost, rollback) before it runs. Costs are checked against the price pages then.

| Change | Rollback |
|---|---|
| Image build, tagged `--no-traffic` revision with a complete environment file | Remove tag |
| Firebase authorized domain for the preview | Remove it |
| TTL on new collections; bucket lifecycle rule for `uploads/` merged with existing config; missing IAM only | Disable TTL; reapply exported config; remove binding |
| BigQuery daily query quota sized from observed use | Remove override |
| Flags, reserve accounts, limits | Move traffic to the prior revision |
| Traffic to R1, then R2 | Same command to the prior revision |
| Minimum 2 instances on 3 and 4 December; minimum 0, maximum 4 after judging | Prior revision |
| Remove old preview tags | Re-tag |

R2 to R1 is the normal rollback. Going back to `d67dc57` loses access to newer jobs. Gemini-only trouble uses fallbacks and a limits revision. After release, merge to `v3` and `main` as recorded on 27 November and tag `arc-rc-<date>`.

## 10. Pitch day

Rehearse 2 December on preview and 3 December on production with the presenter account and a hotspot, including one forced fallback. The Gemini day resets at 02:30 Singapore time. Before the slot: check revision, remaining budget and sign-in; have an approved lot, its PDF and a loaded summary; keep a second account and laptop and a video labelled "Recording". No setup guarantees zero failures; each dependency has a stated fallback.

## 11. Risks

| Risk | Response |
|---|---|
| Scope exceeds time | Checkpoints and owner decision |
| qa-05 session still writing | REL-00 waits; asked at 18:00 on 30 November |
| Open access spends the shared Gemini budget | Per-account limits, reserve, reuse, fallbacks |
| History evidence slows or breaks planning | Acceptance step 5; flag as kill switch |
| Real photo score differs from the earlier statement | Publish the real result |
| Upload safety not proven | Uploads stay off and the owner is told |
| Live settings differ from records | REL-02 before relying on them |
