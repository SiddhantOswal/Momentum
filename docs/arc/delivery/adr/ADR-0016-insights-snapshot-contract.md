# ADR-0016: One insights snapshot for the page and the Arc summary

Status: Accepted in `finals-plan.md` (30 November 2026). Contract frozen for parallel build; open points at the end.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0009, ADR-0015, ADR-0017, ADR-0019. Tickets INS-02 to INS-09.

## Context

- The page reads `/impact/summary`, `/api/status`, `/api/lots` and `/risk/explanation` (`web/src/pages/Insights.tsx`). Several cards are fixed placeholders (`web/src/pages/insights/Sections.tsx`).
- The attribution card spends a Gemini call (`web/src/pages/insights/Attribution.tsx`; `POST /risk/explanation`, `index.mjs:1227`).
- `/insights/*` is already rate limited per address (`index.mjs`, `app.use("/insights/*", apiRateLimit)`).

## Decision

`src/insights/snapshot.js` exports `buildInsightsSnapshot({ principal, signal }, deps)`. `GET /insights/page` and the Arc summary tool both call it. Zod schemas live in `src/insights/contracts.js` and the route validates its own response.

### `GET /insights/page`

`requireSupervisor`; no query parameters; `Cache-Control: private, no-store`. 401 as other routes; 503 only if no principal-scoped read can start. A section failure is still 200.

```ts
type Section<T> =
  | { status: "ready"; data: T }
  | { status: "empty"; reason: "no_plan" | "no_approved_plan" | "no_history" | "no_hours_entered" }
  | { status: "unavailable"; reason: "source_failed" | "not_configured" | "not_connected" };

type Response = {
  ok: true;
  version: "insights-page-v1";
  generatedAt: string;          // ISO instant
  timeZone: "Asia/Kolkata";
  today: string;                // YYYY-MM-DD in that zone
  sections: {
    latestPlan: Section<LatestPlan>;
    models: Section<Models>;
    history: Section<History>;
    softwareChecks: Section<SoftwareChecks>;
    photoAccuracy: Section<PhotoAccuracy>;
    jobCard: Section<JobCard>;
    delivery: Section<Delivery>;
    planning: Section<Planning>;
    capacity: Section<Capacity>;
  };
};

type PlanStatus = "draft" | "approving" | "approved";
type Defect = "WARP" | "DELAM" | "STRENGTH" | "PRINT" | "CRACK";

// AccountPlanEntry is the ADR-0015 schema.
type LatestPlan = AccountPlanEntry & { status: PlanStatus; approvedAt: string | null };

type Models = {
  split: string | null;
  rows: { defect: Defect; r2: number | null; sampleCount: number | null;
          useClass: "optimizer" | "advisory" | "abstain" }[];
};

type History = {
  basis: "modeled";
  months: {
    month: string;                            // "2026-05" to "2026-11", all seven, ascending
    lots: number;                             // 0 when there are no modeled lots
    boxes: number;
    mainDefect: Record<Defect, { lots: number; sharePct: number | null }>;  // null when lots is 0
  }[];
};

type SoftwareChecks = {
  testedCommit: string; testedAt: string;
  suites: { id: "unit" | "evals_offline" | "browser" | "web_build";
            status: "passed" | "failed" | "not_run";
            total: number | null; passed: number | null; failed: number | null; skipped: number | null }[];
};

type PhotoAccuracy = {
  testedCommit: string; ranAt: string; model: string;
  total: 10; matched: number; mismatched: number; failed: number;
};

type JobCard = { jobId: string; lotId: string; itemCode: string; approvedAt: string; bytes: number; pages: number };

type DueState = {
  dueDate: string | null;
  dueDateSource: "order_review" | "not_on_order" | "review_unavailable" | "no_review";
  daysRemaining: number | null;               // dueDate minus today, whole days; negative when past
  late: boolean | null;                       // true when dueDate < today; null without a due date
};

type Delivery = DueState & {
  lotId: string; jobId: string; itemCode: string;
  plannedAt: string; status: PlanStatus; approvedAt: string | null;
  dispatch: { status: "not_connected" };
};

type Planning = { rows: (DueState & {
  lotId: string; jobId: string; itemCode: string; quantity: number; plannedAt: string; status: PlanStatus })[] };

type Capacity = {
  printing: { lotId: string; jobId: string; itemCode: string; quantity: number; printSpeedSpm: number;
              runHours: number | null; noHoursReason: "basis_unconfirmed" | "no_ink" | null }[];
  drying: { lotId: string; jobId: string; itemCode: string; plannedDryingHours: number }[];
  unsupportedStages: ["Single facer", "Sheet cutting", "Pasting", "Cut and crease", "Slotting",
                      "Stitch and glue", "QC and bundling"];   // shown as "no supported formula yet"
  operator: { hours: number | null; enteredAt: string | null; version: number | null };
};
```

### Section rules

| Section | Source | ready | empty | unavailable |
|---|---|---|---|---|
| latestPlan | `account_plans` and revisions | newest visible entry | `no_plan` | read failed |
| delivery | same entry | as latestPlan | `no_plan` | read failed |
| planning | all visible entries (at most 20), sorted by `dueDate` ascending, missing last, then `plannedAt` ascending, then `jobId` | one row or more | `no_plan` | read failed |
| capacity | visible entries and `account_capacity` | a visible plan or entered hours | `no_plan` | either read failed |
| models | `config/model-acceptance.json` via the status command's summary and `targetUse` | rows | n/a | no accepted set |
| history | `sql/insights/monthly_history.sql` on `prepagent.lots` | any month has lots | `no_history` | query failed or not configured |
| softwareChecks, photoAccuracy | ADR-0019 files | commit matches | n/a | `not_connected` |
| jobCard | approved entry with the newest `approvedAt`; PDF read through `getJobCard` | bytes and pages from that file | `no_approved_plan` | download failed or no storage port |

Notes:

- `history` uses the fixed range 1 May to 30 November 2026, so the page does not gain a December column on pitch day. Share of main defect = lots with that `primary_defect` divided by lots in the month, computed in code. The query counts lots, sums `quantity` and counts by month and defect. Which months hold rows is UNVERIFIED until the reconciliation query runs (`sql/dash_monthly.sql` states data to September 2026).
- Printing: `runHours = quantity / printSpeedSpm / 60` using the recommended levers, gated by a code constant that stays false until the owner's question 1 (one printed sheet is one box blank) is confirmed. With `inkColors = 0` the reason is `no_ink`.
- Drying is the planned duration, not machine or labour time.
- Page count: the renderer writes uncompressed PDFs (`src/job-sheet-pdf.js:368-371`), so count page objects in the bytes. The parser must be tested against the renderer's output (UNVERIFIED today). No new dependency.
- The low-confidence warning uses `modelUse` from `/api/status` (page and Home) or `models.rows[].useClass`; both read the same config.
- Each section runs in parallel with its own deadline (proposed 10 s; not measured) so one slow source cannot use the 60 s request limit.

### `PUT /insights/capacity`

Body `{ "operatorHours": number | null, "expectedVersion": number | null }`. `requireSupervisor`, same origin. Stored in `account_capacity/{sessionId}`: `{ ...base, ownerSessionId, operatorHours, enteredAt, version }`, written in a transaction. Returns `{ ok: true, operator: { hours, enteredAt, version } }`. A version mismatch is 409 `CONFLICT`, except that a repeat of the value already stored returns 200. Validation: finite and not negative. The upper bound and the period the hours cover (day, shift or week) are not defined by the plan; the owner must say before the label is written.

### `GET /insights/attribution?jobId=`

`requireSupervisor`; a job the caller does not own is 404.

```ts
{ ok: true; jobId: string; source: "bigquery-ml"; settings: "recommended";
  rows: { defect: Defect; predictedPct: number; typicalPct: number; driverRank: 1|2|3;
          driver: string; attributionPts: number; lowConfidence: boolean }[] }
```

Runs `sql/explain.sql` with the stored order, conditions and recommended levers, as the explanation service does (`src/google-cloud/risk-evidence-service.js`, `levers = inputOptimization.best.levers`). Same row checks (abstain dropped, no Print without ink, prediction within 0.001 of the stored rate), model acceptance and version guard. Cached in a bounded in-process map keyed by job ID and model versions. A stored record whose savings are not in INR is 409 `CONFLICT`. 503 `SERVICE_UNAVAILABLE`, `MODEL_VERSION_MISMATCH` or `MODEL_VERSION_UNVERIFIED` otherwise.

The existing explanation adapter is built only when Gemini calls are allowed (`src/service-ports.js:641-662`). This route needs its own BigQuery-only adapter built outside that gate, with the 80 MiB cap and the version guard.

Attribution and the static cards are not snapshot sections. ADR-0017 says how the summary treats them.

## Alternatives

- The page calls several routes and Arc composes its own reads: two sources that drift. Rejected.
- One all-or-nothing response: one failed query blanks the page. Rejected.
- A stored snapshot document: stale copy of data that is cheap to read. Rejected.

## Consequences

- Backend and frontend build against this contract; a change needs an edit here first.
- Failure modes: each source maps to `unavailable` for its section. A due date or history gap is shown, not filled.
- Retries: no server retry in the snapshot; the user reloads.
- Quotas and cost per load: up to 22 Firestore document reads (index, 20 revisions, capacity); at most one history query (default 50 MiB cap, cached in process, proposed 10 minutes); at most one PDF download (10 MiB cap), with bytes and pages cached by job ID because an approved card does not change. Attribution: one query up to 80 MiB per uncached job, no Gemini. Page loads at demo load are not stated, so rupees per day are UNVERIFIED; the BigQuery daily quota in plan section 9 bounds it.
- Cloud change: TTL on `account_capacity` (proposed 180 days).
- Rollback: older revisions have none of these routes and ignore the new collection.
