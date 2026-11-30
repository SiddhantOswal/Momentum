# ADR-0015: Latest-lot index `account_plans`, written when a revision becomes current

Status: Accepted in `finals-plan.md` (30 November 2026). Open points at the end.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0002, ADR-0003, ADR-0013. Ticket INS-01.

## Context

- Insights needs the signed-in user's latest planned lot. The live list is ordered by update time and its publish never fails the request (`src/google-cloud/live-store.js`, `publish`, `orderBy("updatedAt")`).
- `LotHeadDocSchema` and `LotRevisionDocSchema` are strict (`src/state-schemas.js:288-331`). A new field would make an older revision unable to read the record.
- `makeCurrent` runs one transaction over head, revision and previous revision (`src/google-cloud/firestore-lot-store.js:283-321`). Its only caller is `finishRevision` (`src/commands/plan-lot.js:124`), used by the dashboard and Arc.
- The order's delivery date is read as `DD-MM-YYYY` (`src/schemas.js:92`, `:118`) and kept in the stored review, which Firestore deletes after 24 hours (`src/purchase-order-review.js:12`). It is not on the JobSheet.

## Decision

One document per account, `account_plans/{ownerSessionId}`, written in the same `makeCurrent` commit. Schema in `src/state-schemas.js`:

```js
export const PlanRiskSchema = z.object({
  scrapPct: z.number().min(0).max(125).nullable(),   // risk.totalScrapPct is optional
  scrapKg: z.number().nonnegative(),
  scrapCost: z.number().nonnegative(),
  currency: CurrencySchema,
  primaryDefect: DefectSchema,
}).strict();

export const DueDateSourceSchema = z.enum([
  "order_review",        // dueDate is set
  "not_on_order",        // the review has no delivery date
  "review_unavailable",  // the review could not be loaded or did not match
  "no_review",           // planned without a review reference
]);

export const AccountPlanEntrySchema = z.object({
  lotId: LotIdSchema,
  jobId: ArcJobIdSchema,
  revisionNumber: z.number().int().positive(),
  plannedAt: TimestampSchema,                         // revision createdAt
  orderId: z.string().min(1).max(120),
  itemCode: z.string().min(1).max(80),
  quantity: z.number().int().positive(),
  inkColors: z.number().int().min(0).max(4),
  dueDate: DateSchema.nullable(),                     // YYYY-MM-DD
  dueDateSource: DueDateSourceSchema,
  baseline: z.object({ levers: LeversSchema, risk: PlanRiskSchema }).strict(),
  recommended: z.object({ levers: LeversSchema, risk: PlanRiskSchema }).strict(),
  changes: z.array(LeverChangeSchema.pick({ lever: true, from: true, to: true })).max(3),
  savings: z.object({ kg: z.number().finite(), amount: z.number().finite(), currency: CurrencySchema }).strict(),
}).strict().refine((e) => (e.dueDate !== null) === (e.dueDateSource === "order_review"));

export const AccountPlansDocSchema = z.object({
  ...base,                                            // schemaVersion, createdAt, updatedAt, expiresAt
  ownerSessionId: SessionIdSchema,
  entries: z.array(AccountPlanEntrySchema).max(20),   // newest plannedAt first
  version: z.number().int().nonnegative(),
}).strict();
```

Write rules:

1. `makeCurrent({ lotId, jobId, revisionFingerprint, plan, signal })`. `plan` is the entry without `lotId`, `jobId`, `revisionNumber` and `plannedAt`; the store fills those from the revision. It is optional in the store signature and always passed by `finishRevision`.
2. The owner is `head.doc.ownerSessionId`. The index document is read inside the transaction before any write.
3. The new entry replaces any entry with the same `jobId`, entries are sorted by `plannedAt` descending (ties by `jobId`), and the first 20 are kept. Sorting matters because an older registered revision can finish after a newer one.
4. `expiresAt` is 180 days after the write, matching revision retention (`firestore-lot-store.js:39`).
5. The idempotent early return (`:291-293`) and the superseded-by-edit return (`:297-305`) write no entry. Because entry and CURRENT status commit together, a replay never needs a backfill.

Values come from the stored JobSheet in the command result: `scrapPct` = `risk.totalScrapPct ?? null`, `savings.amount` = `jobSheet.savings.inr`, `savings.currency` = the risk currency, which is how the draft write fills the stored row (`src/job-draft-persistence.js:25-26`). A test must show these equal `GET /jobs/:id`.

Due date capture, in `planLot`, before `submitJob`:

- With `reviewId`: call `servicePorts.loadPurchaseOrderReview({ reviewId, ownerSessionId })`. Accept it only if `reviewFingerprint` matches. Convert `result.purchaseOrderDocument.deliveryDate` to `YYYY-MM-DD`; absent gives `not_on_order`.
- Load failure or mismatch gives `review_unavailable` and planning continues; the existing confirmation step still decides whether the plan is valid.
- Without `reviewId`: `no_review`.
- Arc passes `reviewId` through the same command (`src/arc/tools/plan-lot.js:48-58`), so both routes behave the same.
- `loadReview` needs the durable review store (`src/purchase-order-review.js`, `loadReview`); with it off every entry reads `review_unavailable`. The live flag value is UNVERIFIED.

Read rules: status is never stored in the index. The reader loads `lot_revisions/{jobId}` for each entry and shows `CURRENT` as `draft`, `APPROVING` as `approving`, `APPROVED` as `approved` (with `approvedAt`). `SUPERSEDED`, `FAILED`, `PENDING` and missing revisions are left out. If the newest draft is superseded by a condition edit, the cards move to the next visible plan until the lot is planned again.

## Plan points that do not fit the code

- The plan's field list omits `inkColors`, which the capacity rule "none without ink" needs, and `itemCode` and `orderId`, which the cards name. They are added.
- The due date cannot be taken from `makeCurrent` or the job record; it needs the extra review read above.

## Alternatives

- Live list: ordered by update time, publish failures swallowed. Rejected.
- Query `lot_heads` by owner: needs an index and heads expire after 30 days. Rejected.
- Add fields to head or revision: breaks rollback to an older reader. Rejected.
- Write the index after `makeCurrent`: two sources that can disagree. Rejected.

## Consequences

- Failure modes: an index read or write failure fails the whole transaction, so the plan returns 503 and the revision stays PENDING; retrying with the same idempotency key finishes it. A stored index that fails its schema blocks planning for that account until the document is deleted (it holds only derived data). This is the price of one commit.
- Retries: the existing transaction retry, at most 3 rounds (`firestore-lot-store.js:156-181`). All plans of one account share the document, so parallel plans by one account contend.
- Quotas and cost per day: one extra Firestore read and write per plan, one extra read of the review per plan; at 10 plans per session per day this is at most 20 extra reads and 10 writes per account. Rupee price UNVERIFIED.
- Cloud change: TTL policy on `account_plans`.
- Lots planned before release, or on R1 after a rollback, are not indexed. Shown as the empty state.
- Rollback: an older revision ignores the collection. Nothing else changes.
