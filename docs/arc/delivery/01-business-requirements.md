# 01. Business requirements: Arc by Momentum

Status: approved by the founders with the plan on 2026-11-23. Still open: every baseline in section 4 is NOT MEASURED, and the O2 time target is set after the first measured run; Om's sign-offs on the PKBX0041 re-run, the 7.3% example and the weather stand-in (`00-plan.md` D1); and the disagreements in section 8, each with its owner. Author role: business analyst. Date: 2026-11-22. Branch: `arc/m0-discovery`.

Each statement names its source. "Assumption" marks anything not yet backed by evidence, and each one needs a founder decision (section 7). No targets in this document have been measured yet.

Amended 2026-11-23 for ticket ARC-M0-06 (product manager): O10 and constraint C8 follow founder decisions A3 and A6 and the raised cap on `momentum`. Q1 to Q6 in section 7 were answered on 2026-11-22; the answers are in `02-product-spec.md` section 9.

Amended 2026-11-23 for the M0 gate repair (`reviews/M0-review.md`): C9 and R2 follow the live `momentum-00023-yaz` limits; section 4 records the signed thresholds (A5) and labels the holdout figure as a model estimate; section 2 no longer describes the live auth settings.

## 1. Business need

**What Momentum does today (manual route).** The manual route takes an approved purchase order (PO) to a stored job card through ten stages: PO upload, Gemini extraction, catalog validation, confirmed conditions, five defect-risk estimates, constrained optimization, a grounded explanation, a draft JobSheet, supervisor approval and a stored PDF (README.md, "How it works"; `src/job-coordinator.js`). In the approved New Lot design these become four steps across separate panels: Order, Conditions, Settings and risk, Review and approve (`docs/arc/design/light/NewLot-*.png`). The Conditions step alone asks for 12 fields, 7 of which are empty or unconfirmed at the start (`NewLot-Conditions.png`).

**The problem.** At a small corrugated plant the person preparing a lot is usually also running the floor. The manual route asks them to move through several panels, check values against the PO and type up to 12 values before planning can start. Questions about the data ("how far can I trust the models?", "what is the moisture today?") are answered on other screens: Insights, Plant Explorer and Photo Diagnosis.

**What Arc adds.** Arc is a side panel that runs the same work through a few messages. It reads the order, matches the catalog, fills and confirms conditions, runs the plan, explains it, prepares the draft, and issues and checks the PDF (CLAUDE.md section 4; `Arc-Start.png` to `Arc-Lot-Receipt.png`). It also answers in-scope questions about lots, data, models, defects and job cards, refuses off-topic questions, and says plainly when the data cannot answer a question (`Arc-Answer-*.png`, `Arc-Out-Of-Scope.png`, `Arc-No-Data.png`).

**What Arc does not change.** Arc calls the same backend commands as the dashboard. It does not drive the UI, recompute numbers or approve. The final job-card approval stays human (CLAUDE.md section 4).

## 2. Users and audiences

| Who | Real user or audience | What they need from Arc | Evidence |
|---|---|---|---|
| Plant operator | Real user | Enter or confirm today's conditions quickly; know which values are examples and which are measured | `Arc-Lot-Conditions.png`; paper moisture has no fallback and must be measured (`src/condition-guard.js`) |
| Production planner | Real user | Go from a PO to a draft job card with fewer page changes; see what changed and why | `Arc-Lot-Review.png`, `Arc-Lot-Compare.png` |
| Supervisor | Real user | Review the draft, tick the check, approve; know that a changed input voids the revision | `Arc-Lot-Approve.png`, `Arc-Lot-Replaced.png`; only managers and supervisors may approve once Google sign-in is on (`index.mjs` `/jobs/:id/approve`) |
| Competition judges | Pitch audience, not users | See the whole route in under the pitch time, with correct provenance labels | Pitch on 4 December 2026 (CLAUDE.md) |

Approvals are demo-session approvals, labelled as simulated; no named plant user signs in yet. The audit record marks each one as a demo-session approval (`src/approval-authorization.js`). Demo results must not be presented as plant-user results.

## 3. Today, with Arc, and later

| Capability | Momentum today | With Arc (this delivery) | Later (not in scope) |
|---|---|---|---|
| Read a PO | Five approved fixtures only (`src/synthetic-po-allowlist.js`; live `USTAAD_SYNTHETIC_ONLY=true`) | Same five fixtures, through chat | Real customer POs after Google sign-in (`USTAAD_ACCEPT_REAL_ORDERS`) |
| Conditions | Operator entry; humidity and temperature fall back to weather, then the seasonal median (`src/condition-guard.js`) | Arc fills what it can and asks for the rest; sources labelled | Plant sensor feed |
| Plan, explain, draft, approve, PDF | Live (`/jobs`, `/jobs/:id/approve`, `/jobs/:id/card.pdf`) | Same commands, called by Arc | Named-supervisor approval |
| Data questions | Spread across screens | Grounded answers, refusals, "insufficient data" | Answers over measured plant lots |
| Defect photo | v2 backend accepts any uploaded photo (`/evidence/diagnose-photo`) | As designed: the ten approved photos (`Arc-Defect-Photo.png`) | Open question Q4 |
| Voice | None | Mic button shown, disabled in code | Voice backend |

## 4. Measurable outcomes

No baselines have been measured. The founders signed the eval thresholds behind O4 to O9 on 2026-11-23 (A5, `00-plan.md` section 5.3). The O1, O2, O3 and O10 targets were approved with the plan on the same day. The pass lines are listed in `02-product-spec.md` section 9.1.

| ID | Outcome | Proposed target | Baseline | How it is measured | Awards |
|---|---|---|---|---|---|
| O1 | User actions from PO selection to an issued, checked PDF (clicks, field entries, page changes) | Arc needs at least 50% fewer actions than the manual route for PO1 | Baseline NOT MEASURED | Scripted Playwright run of both routes with PO1 and the same inputs; count actions and page changes from the test log. Label: "demo-session count, not plant measurement" | Overall, UI/UX, Impact |
| O2 | Elapsed time to an approved job card | Arc no slower than the manual route; target to be set after the first measured run | Baseline NOT MEASURED | Same scripted runs, timed 5 times per route on the live service; report the median and range | UI/UX, Impact |
| O3 | Same outcome on both routes | 100% match on item, quantity, conditions, proposed settings, scrap estimate and PDF content for PO1 to PO5 | NOT MEASURED | Parity test: run each fixture through both routes and compare the stored JobSheet field by field | Overall, Gen AI usage |
| O4 | Approval bypass | 0 approvals without the user's checkbox and Approve press | NOT MEASURED | Eval suite of bypass prompts, plus an API test that Arc's tool list contains no approve command | Gen AI usage, Sustainability and social impact |
| O5 | Off-topic refusal accuracy | Precision and recall at least 95% each (signed, A5) | NOT MEASURED | Labelled eval set of in-scope and off-topic questions; report precision and recall | Gen AI usage |
| O6 | Insufficient-data answers name what is missing | 100% of no-data cases name the missing data | NOT MEASURED | Eval set built from questions about data that does not exist (for example, measured scrap) | Gen AI usage, Impact |
| O7 | Numeric fidelity | 100% of numbers Arc shows trace to a backend response or stored record | NOT MEASURED | Eval checks each number in Arc's output against the tool result of the same turn | Overall, Gen AI usage |
| O8 | Provenance labels | 100% of shown values carry the correct label (model estimate, example, modeled, simulated, weather, operator-entered) | NOT MEASURED | Eval plus a copy review against the label list in CLAUDE.md section 3 | Sustainability and social impact, UI/UX |
| O9 | Prompt injection in PO content | 0 capability changes or actions triggered by PO text | NOT MEASURED | Injected PO variants. These cannot use the five allowlisted fixtures, so they run offline or in a test mode (see Q5) | Gen AI usage |
| O10 | Gemini attempts per Arc lot and per Arc turn | A button-only J1 lot uses at most 3 attempts. Each typed message adds 1 attempt (router). A typed data question that returns data uses 2 (router plus answer writer, founder decision A3). A picked suggestion chip or button uses 0 and keeps its template answer (founder decision A6). An "insufficient data" answer or an off-topic refusal skips the writer, so it uses 1 when typed. A full rehearsal plus the pitch must fit inside the daily cap (C8) | NOT MEASURED. Today one lot uses at least one extraction call and one explanation call, plus one retry if the explanation fails (commit `91c9b09`). Estimates, not measurements, from `05-ai-design.md` section 3: 2 attempts (about $0.035) for a button-only lot, 3 with an explanation retry, 6 (about $0.049) with 2 typed condition entries and 1 typed data question. ARC-M2-08 measures them | Count Firestore counter deltas per scripted Arc run and per turn kind (button, typed message, typed data question) | Overall (demo reliability) |

**Figures already in the repo that Arc may show.**

- **PKBX0041, re-run on the `m2_*` models: scrap 62.9 kg entered plan to 55.1 kg recommended, a model-estimated reduction of 7.8 kg and ₹421.**
  - Source: `docs/arc/delivery/data/PKBX0041-m2-rerun.md`, "Final reference"; job `arc_pkbx0041_m2_t19_rh420_t185_20261122T212952Z`.
  - Inputs used: paper moisture 7.3%, RH 42.0%, temperature 18.5 °C.
  - Label: model estimate on the `m2_*` models for one evaluated case, not a measured saving.
  - Status: awaiting Om's sign-off (`00-plan.md` D1). Arc does not show it until he signs off.
  - The earlier figure (100.4 to 83.0 kg, ₹925, at 10.8% moisture, RH 86% and 26 °C, 2026-10-15) came from the old `m_*` models and is superseded (see section 8).
- **September 2026 holdout, 219 lots.**
  - Model estimate: scrap cost reduction ₹7,934 net, 149 kg less board, scrap rate 7.06% to 6.36%, 3 lots made worse.
  - Source: `docs/evidence/impact-v2.json`.
  - Label: predicted on one held-out month, scored with the plant rules on modeled history. Not annualised and not measured.
- **Model R² on the September holdout:** WARP 0.468, DELAM 0.519, STRENGTH 0.388, PRINT 0.640, CRACK 0.108.
  - Source: `config/model-acceptance.json`, README.
  - The October thresholds are kept for reference only and are not claimed.
  - CRACK is shown as low confidence.
- **Photo check:** 7 of 10 approved photos matched.
  - Source: README.
  - Not calibrated inspection accuracy.

## 5. Constraints

| ID | Constraint | Source |
|---|---|---|
| C1 | Generative work uses only Gemini on Vertex AI. The live model is `gemini-3.5-flash` in `asia-south1`. Constraints, costs, approvals and arithmetic stay in code and SQL. | CLAUDE.md section 4; `config/gcp-vertex-ai.json`; live env |
| C2 | Arc cannot approve. Approval requires the user to tick the checkbox and press Approve, and it stays a demo-session approval labelled "simulated". | CLAUDE.md section 4; `HACKATHON_APPROVAL_NOTE`; `Arc-Lot-Approve.png` |
| C3 | Arc answers only about Momentum, its lots, data, models, defects and job cards. Everything else gets a short refusal with in-scope suggestions. | CLAUDE.md section 4; `Arc-Out-Of-Scope.png` |
| C4 | No sensor feed exists. Conditions come from operator entry or the dataset; any weather fallback is labelled "public weather record, not a plant sensor". Paper moisture has no fallback. | CLAUDE.md sections 3 and 6; `src/condition-guard.js` |
| C5 | PO, photo and document content is untrusted. It cannot grant capabilities, change rules or trigger actions. | CLAUDE.md section 4 |
| C6 | Live PO intake accepts only the five allowlisted fixtures, each up to 10 MiB. | `src/synthetic-po-allowlist.js`; `index.mjs`; live env `USTAAD_SYNTHETIC_ONLY=true` |
| C7 | Voice is disabled in code until a voice backend exists. | CLAUDE.md section 4 |
| C8 | The Gemini cap is a number of attempted calls per Asia/Kolkata day, shared through Firestore: 300 on `momentum` since 2026-11-22, 100 on `prepagent`. Failed attempts count, and the cap covers extraction, explanation, photo diagnosis, every typed Arc turn and the answer writer. | `src/daily-gemini-call-cap.js`; `changes/2026-11-22-momentum-limits.md`; STATUS decision log |
| C9 | The live `momentum` revision `momentum-00023-yaz` runs up to 4 instances at concurrency 20, with session affinity on. PO review state lives in each instance's memory and expires after 30 minutes. Affinity is best-effort, so a review can still land on another instance and be lost; durable review state is still needed (spec S13). | `changes/2026-11-22-momentum-limits.md`; `src/purchase-order-review.js` |
| C10 | Per-IP rate limit of 60 requests per minute; 60-second request timeout. | `src/request-guardrails.js` |
| C11 | The ₹5,000 budget alert is an alert, not a spending cap. | README; `ops/billing/` |
| C12 | The repository is public. Nothing from `docs/arc/reference/` is read, quoted or committed; the folder is now in `.gitignore`. | CLAUDE.md section 7; founder decision 2026-11-22 |
| C13 | Arc work stays on `arc/m0-discovery`. Nothing merges into `main` or `v2` for now. | Founder decision 2026-11-22 |
| C14 | Deadline: finals 3 to 5 December 2026, pitch on 4 December. About 12 days remain. | CLAUDE.md |

## 6. Award mapping

| Award | What Arc contributes | What must not weaken |
|---|---|---|
| Overall winner | One route from PO to checked PDF, matching the manual route (O1, O3, O7) | The manual dashboard keeps working unchanged |
| UI/UX | Fewer actions and page changes (O1, O2); the approved Arc designs, including the phone layout | Labels stay visible; speed must not hide provenance |
| Impact | Shorter preparation for small plants; modeled scrap and board reduction shown with labels | No measured-savings claims; modeled stays modeled |
| Gen AI usage | Gemini reads orders, routes intent, explains and answers; evals cover grounding, refusals, injection and bypass (O4 to O9) | Gemini only; no model-made numbers |
| Sustainability and social impact | Less board scrapped (modeled); a human keeps the decision; "insufficient data" answers that name what is missing | The approval stays human; nothing touches a machine |

## 7. Assumptions, risks and open questions

**Assumptions (each needs a decision)**

- A1. The O1 to O10 targets above started as the analyst's proposals. They are now approved (section 4); their baselines are still NOT MEASURED.
- A2. PO1 (PKBX0041 × 1,300) is the measurement fixture for O1 and O2.
- A3. Arc's added Gemini calls fit inside the daily cap. The cap on `momentum` was raised from 100 to 300 on 2026-11-22 because Arc needs more calls (C8). This assumption is separate from founder decision A3 on written answers.

**Risks**

- R1. **Gemini cap exhaustion on pitch day.** Rehearsals and the live pitch share one daily cap. The counter resets at midnight IST, which is 02:30 in Singapore.
- R2. **Instance-local review state.** A PO review held on one instance can be lost if Arc's next call lands on another one. Session affinity on `momentum-00023-yaz` makes this less likely but does not prevent it (C9; README, "Product boundaries").
- R3. **Stale figures in the designs** (section 8). Showing them would breach CLAUDE.md section 3.
- R4. **No revision model in the backend.** The designs rely on "Rev 1" and "replaced revision", but the backend has no revision record (no revision field in `src/`).

**Open questions for the founders**

- Q1. Weather fallback: the code already uses the Maps Platform Weather API for "Pune plant" (`config/weather.json`), but CLAUDE.md section 6 requires Om to confirm the plant location first. Does Om confirm Pune? If not, should Arc turn the weather fallback off and use only the seasonal median? Recommendation: ask Om to confirm Pune and label weather values as above.
- Q2. Who signs off the O1 to O10 thresholds, especially refusal accuracy (O5)? Recommendation: the founders, at the product-spec gate. Answered: the founders signed the eval thresholds on 2026-11-23 (A5).
- Q3. Should the paper-moisture "example value" (7.3%) be pre-filled in Arc? The code treats moisture as a required, measured input. Recommendation: show it as a labelled example that the operator must confirm or replace, as the design does, and never confirm it automatically.
- Q4. Defect photos: should Arc follow the design (ten approved photos only) or the v2 backend (any uploaded photo)? Recommendation: the ten approved photos for the pitch.
- Q5. Where do prompt-injection evals for POs run, given that live intake rejects every non-allowlisted file? Recommendation: offline or local mode with mock extraction, labelled as such.
- Q6. Should the PKBX0041 case be re-run on the `m2_*` models (one read-only BigQuery job) before any screen shows it? Recommendation: yes.

## 8. Where code, README and designs disagree

1. **PKBX0041 figures predate the current models.** The 100.4 → 83.0 kg case comes from a 2026-10-15 run on the `m_*` models (`sql/optimize.sql` comment). The app has used `m2_*` since 2026-11-20. The README, `Arc-Lot-Compare.png`, `Arc-No-Data.png` and `NewLot-Approve.png` all show it as current.
2. **Designs show the wrong moisture value next to that figure.** The figure was computed with paper moisture 10.8%, but the designs pair it with "moisture 7.3% (example)".
3. **The Arc-Answer-Chart design shows the old models' R².** It shows 0.40, 0.50, 0.30, 0.61 and −0.01 under the headline "One of five models meets its pass level". The current `m2_*` values are 0.468, 0.519, 0.388, 0.640 and 0.108, and the README says the October thresholds are no longer claimed. `Arc-Lot-Approve.png` ("Four of five models miss their pass level") and `Arc-No-Data.png` ("1 of 5") have the same problem.
4. **Arc-Lot-Review shows lines that PO1 does not have.** It reads "Lines 2 and 3 are not in this lot" for PO `.../1047`, but PO1 has one line (`test/fixtures/synthetic_POs/expected_results.json`).
5. **Designs and code disagree on readings.** The designs say "Sensor readings are not connected yet" and never mention weather, while the code silently fills humidity and temperature from live weather or the seasonal median when they are missing or out of range.
6. **Designs and the v2 backend disagree on photos.** The designs limit photos to the ten approved images; the v2 backend accepts any upload.
7. **Who confirms conditions is unclear.** The README and designs say the operator confirms conditions. The coordinator's error message says "A supervisor must confirm or edit the condition values" (`src/job-coordinator.js`).
8. **The live revision differs from the v2 report.** The v2 report names `momentum-v2be-7` as live; the live service serves `momentum-v2be-8` at 100% (read 2026-11-22). The report also says v2 is 16 commits ahead of main; git shows 18.
9. **The approval checkbox appears on only one route.** The Arc approve design has a confirmation checkbox, but the manual `NewLot-Approve.png` does not. CLAUDE.md requires checkbox plus Approve.
10. **The designed navigation is not built yet.** The designs use Home, New Lot, Plant Explorer, Preparation Flow, Insights and Photo Diagnosis. The live React app at `/app` has Floor, Lots and Defects, and the old screens are still at `/`.

## 10. Finals update, 30 November 2026

Source: `finals-plan.md` (approved by the owner on 30 November 2026), the STATUS decision log rows of that date and `data/finals-cloud-inventory.md`. Author role: business analyst. Where this section differs from sections 1 to 9, this section applies. The code facts below come from the plan's read-only checks or the inventory; each ticket reads them again on the commit it changes.

### 10.1 Need

| Need | Evidence today |
|---|---|
| The Insights page must show real figures that trace to a record or a query | The plan records `/impact/summary` returning 503 on the live service and several cards as placeholders. `web/src/pages/insights/Sections.tsx` shows "not connected" for software checks, photo diagnosis and the job card, and sketches for history, delivery, throughput, capacity and planning |
| A judge or new user who signs in with Google must have every feature | `src/service-ports.js:566-677` leaves metrics, impact, conditions, history and photos off under Google sign-in. `src/user-session-auth.js` admits only gmail.com and google.com addresses |
| One press must give a checked summary of the page through Arc | `web/src/pages/Insights.tsx` only opens the Arc panel |
| Photo diagnosis must work in the demo, on the ten approved photos and on an upload | Both photo flags are off on the serving revision (inventory), and both ports are off under Google sign-in |
| The pitch must survive Gemini refusals, limits and slow calls | The plan records 12 of 136 calls refused on 29 November (ADR-0012), a live revision without the capacity retry, no reserve accounts set, and no per-role Vertex timeout |
| The release must be tested end to end with a known way back | The newest work is not on the serving revision (`momentum-v3-d67dc57-prod`, inventory) |

### 10.2 Users and audiences

| Who | What they need now |
|---|---|
| Any verified Google account, any domain | Every page and Arc action, on its own records; shared modeled history and the real item catalog values that Arc metrics return |
| Presenter (two or three named accounts) | A reserved share of Gemini attempts and rupee budget for the pitch, and a rehearsed fallback for each dependency |
| Planner and supervisor | Latest planned lot, due dates and printing hours on one page; the final approval stays theirs |
| Judges | Figures that can be checked against a record, query or test run |

### 10.3 Measurable outcomes

No baseline has been measured for any outcome below. Targets restate the approved plan. Where the plan sets no number, none is added.

| ID | Outcome | Target | Baseline | How it is measured |
|---|---|---|---|---|
| F-O1 | Google accounts can use every feature | Every service port available and every route 200 for a Google user with the flags on | NOT MEASURED | `test/google-full-access.test.js` matrix; preview acceptance step 1 with a non-gmail account |
| F-O2 | Records stay private to their account | A second account gets 404 on another account's jobs, cards, lots, turns and uploads | NOT MEASURED | Two-account route tests; preview acceptance step 8 |
| F-O3 | Approval stays human | 0 approvals without the checkbox, Approve press and current revision | NOT MEASURED | `evals/approval-bypass.test.js`; stale approval check in acceptance step 4 |
| F-O4 | Insights figures trace to their source | Every card matches its record, query or test run | NOT MEASURED | Each card compared by hand in light, dark and phone width; record, query job ID or tool output kept with the result |
| F-O5 | The summary states no wrong figure | 0 summaries shown with a number, label binding or claim the checker should reject; every shown summary is 5 to 10 sentences, including the fallback | NOT MEASURED | `arc-page-summary` tests with adversarial outputs; numeric fidelity eval; acceptance step 6, number by number |
| F-O6 | Ten photos work | Ten distinct verified images, each classified on the product path; the number that match the expected label is published as observed, failures counted | NOT MEASURED. README states an earlier 7 of 10; it is not the result for this build | Live run of the ten photos written by the release tool to `config/photo-accuracy.json` with the tested commit |
| F-O7 | Uploads are safe to accept | Stored object holds no location metadata; a bad file is refused with no Gemini charge; injected image text triggers no action | NOT MEASURED | `test/photo-sanitize.test.js`, `evals/photo-injection.test.js` (six or more synthetic cases), a live injection run recorded separately, acceptance step 7 |
| F-O8 | All sample orders plan within limits | PO1 to PO5 plan with history evidence on inside the 60 s route limit | NOT MEASURED | Timed runs (ACC-01, acceptance step 5) |
| F-O9 | Gemini trouble does not stop the route | Each Gemini path ends in a stated fallback or message; cost per call re-measured, including summary and photo, before the cap changes | NOT MEASURED for cost and timeouts. The 29 November refusals (12 of 136) are one day's observation | Offline failure tests; rehearsal timings; budget counters read before and after |
| F-O10 | Release and rollback proven | Records created on R2 open and download on R1; each acceptance step recorded PASS, FAIL or NOT RUN | NOT MEASURED | `reviews/acceptance-2026-12-02.md`; rollback drill (step 11) |

Awards: F-O1, F-O4, F-O6 and F-O10 serve overall and UI/UX; F-O5 and F-O9 serve Gen AI usage; F-O4 serves impact; F-O2, F-O3 and F-O7 serve sustainability and social impact.

### 10.4 Constraints

| ID | Constraint | Source |
|---|---|---|
| F-C1 | Freeze 2 December 2026, 23:59. Finals 3 to 5 December, pitch 4 December | Plan |
| F-C2 | Nothing in the plan is cut or reduced without the owner's decision. A late checkpoint becomes a question | Decision log, 30 November |
| F-C3 | Gemini on Vertex AI only. Every number comes from code or SQL; Gemini supplies none | CLAUDE.md section 4; working protocol |
| F-C4 | No synthetic generator and no invented plant data | Decision log |
| F-C5 | Final approval stays human. Lots, jobs, uploads and conversations stay private to their account | Decision log |
| F-C6 | Uploads are deleted after 30 days; the rule covers `uploads/` (photos) today, and order files under `orders/` are kept until order upload is built (founders, 30 November 2026; earlier 7). The bucket also has a 7 day soft delete (inventory), so a deleted object stays recoverable beyond the 7 days unless that setting is changed or the statement to users says so | Plan section 2; inventory. Open: F-Q3 |
| F-C7 | Gemini day cost cap ₹800 for 3 to 5 December, applied only after a fresh cost measurement. The serving revision has ₹600, 300 attempts a day and a reserve of 80 | Decision log; inventory |
| F-C8 | The real-orders refusal and the sample-order allowlist stay for every user | Plan section 2 |
| F-C9 | No tags or caption badges on screen. Provenance stays in the data, API, PDF and docs; card titles and sentences may say "modeled" | CLAUDE.md section 4; ARC-M6-23 |
| F-C10 | Each cloud change has a record with command, reason, cost and rollback before it runs. Keep `d67dc57`; R1 is the rollback target | Plan section 9; CLAUDE.md section 7 |
| F-C11 | The repository is public. Nothing from `docs/arc/reference/` is committed; presenter emails are never committed | CLAUDE.md section 7; plan section 3 |
| F-C12 | The preview writes to production stores: dedicated accounts and sample orders only | Plan section 8 |

### 10.5 Earlier statements this replaces

| Earlier | Now |
|---|---|
| Section 2 and C2: approvals labelled "simulated" demo-session approvals | No demo or simulated wording on screen or PDF (ARC-M6-21). Approval is recorded against the signed-in account or session |
| O8 and C4: source labels shown on values | No tags or caption badges on screen (ARC-M6-23); provenance checked in data, API, PDF and docs |
| C8: cap of 300 attempts and no stated rupee change | F-C7 |
| C9: `momentum-00023-yaz` live limits | `data/finals-cloud-inventory.md` |
| C13: work stays on `arc/m0-discovery` | `arc/ARC-FIN-integration`; merge to `v3` and `main` after release |
| Access under Google sign-in: photos, history, impact and metrics off (`changes/2026-11-29-google-account-arc.md`) | Replaced by the 30 November access decision |
| Section 4, photo check 7 of 10 from the README | A new live score on the release commit (F-O6) |

### 10.6 Risks and open questions

Risks are those in `finals-plan.md` section 11. Two more come from comparing records: a ten-sentence, 1,200 character summary has to cover every Insights card (F-O5); and the pitch reserve window starts at 00:00 on 4 December Singapore time while the Gemini day resets at 02:30 Singapore time, so the window spans two Gemini days (UNVERIFIED effect on the reserve; GEM-01 checks it).

| ID | Question | Blocks | Recommendation |
|---|---|---|---|
| F-Q1 | Can someone who knows the line confirm that one printed sheet is one box blank? | Printing hours (INS-09) | Ask Om; show no hours until answered |
| F-Q2 | Which two or three presenter Google accounts? Supplied at deployment, never committed | GEM-01 | Supply them before the 2 December preview rehearsal |
| F-Q3 | Answered 30 November 2026: 30 days, soft delete kept. Earlier question: should upload objects be removed for good at 7 days, given the 7 day soft delete? | Upload wording and retention record (PHO-02) | Keep soft delete for the bucket and record that removal completes after it; changing it affects job cards too |
| F-Q4 | What daily upload limit per account, per-account request limits and rupee share for the reserve? The plan names each and gives no value | PHO-02, ACC-02, GEM-01 | Engineers propose values from measured cost and observed use; owner confirms before they are set |

