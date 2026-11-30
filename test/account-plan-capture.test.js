// Both routes list a planned lot through planLot, with the due date read while the order review still exists.
import assert from "node:assert/strict";
import test from "node:test";
import { getJob } from "../src/commands/get-job.js";
import { planLot } from "../src/commands/plan-lot.js";
import { mapJobSheetFromBigQuery, mapJobSheetToBigQuery } from "../src/bigquery-mapper.js";
import { accountPlanFields, orderDueDate } from "../src/insights/account-plan.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { createJobSubmissionHandler } from "../src/job-draft-persistence.js";
import { InMemoryIdempotencyStore } from "../src/job-idempotency.js";
import { createStoredJobSheetLookup } from "../src/stored-job-sheet-lookup.js";
import { action, events, fixture } from "./fixtures/arc-turn-runner.js";
import { conditionsFor, lotBackend, PO1, PO1_EXTRACTION } from "./fixtures/arc-lot-flow.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";

const AUDIENCE = "https://momentum.example";
const authenticator = createHackathonDemoAuthenticator({ mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true });
const demoPrincipal = () => authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal;
const succeeded = (frames, tool) => frames.find((frame) => frame.type === "step.succeeded" && frame.tool === tool).resultRef.id;

async function planThroughArc(backend = lotBackend()) {
  const arc = fixture({
    router: () => assert.fail("buttons only"),
    services: backend.servicePorts, commandDeps: backend.commandDeps, lotStore: backend.lotStore,
  });
  const reviewId = succeeded(await events(await arc.post(action("read_sample_order", { sampleId: "PO1" }))), "read_order");
  const lotId = succeeded(await events(await arc.post(action("confirm_order", { reviewId, lineIndex: 0 }))), "confirm_order");
  const planned = await events(await arc.post(action("confirm_conditions", conditionsFor(lotId))));
  const jobId = succeeded(planned, "plan_lot");
  const run = await arc.taskRunStore.get(planned[0].taskRunId);
  const idempotencyKey = run.steps.find(({ tool }) => tool === "plan_lot").idempotencyKey;
  return { backend, principal: arc.principal, lotId, jobId, idempotencyKey };
}

const entriesOf = (backend, principal) => backend.lotStore.getAccountPlans({ ownerSessionId: principal.sessionId });
const untimed = ({ plannedAt: _plannedAt, ...entry }) => entry;

test("New Lot and Arc write the same index entry, with the order's delivery date", async () => {
  const arc = await planThroughArc();
  const [fromArc] = await entriesOf(arc.backend, arc.principal);
  const dashboard = lotBackend();
  const review = await dashboard.dashboard.readOrder(arc.principal);
  const job = await dashboard.dashboard.planLot(arc.principal, { review, lotId: arc.lotId, idempotencyKey: arc.idempotencyKey });
  assert.equal(job.ok, true, JSON.stringify(job.error));
  const [fromNewLot] = await entriesOf(dashboard, arc.principal);

  assert.deepEqual(untimed(fromNewLot), untimed(fromArc));
  const draft = arc.backend.drafts.get(arc.jobId);
  assert.deepEqual([fromArc.jobId, fromArc.lotId, fromArc.revisionNumber], [arc.jobId, arc.lotId, 1]);
  assert.deepEqual([fromArc.itemCode, fromArc.quantity, fromArc.orderId], [PO1.itemCode, PO1.quantity, PO1.context.orderId]);
  assert.equal(PO1_EXTRACTION.deliveryDate, "20-10-2026");
  assert.deepEqual([fromArc.dueDate, fromArc.dueDateSource], ["2026-10-20", "order_review"]);
  assert.deepEqual(fromArc.changes, draft.changes.map(({ lever, from, to }) => ({ lever, from, to })));
  assert.equal(fromArc.savings.amount, draft.savings.inr);
});

test("an order without a delivery date is listed as not on the order", async () => {
  const { deliveryDate: _deliveryDate, ...extraction } = PO1_EXTRACTION;
  const arc = await planThroughArc(lotBackend({ extraction }));
  const [entry] = await entriesOf(arc.backend, arc.principal);
  assert.deepEqual([entry.dueDate, entry.dueDateSource], [null, "not_on_order"]);
});

test("a review that cannot be loaded does not stop planning", async () => {
  const backend = lotBackend();
  const principal = demoPrincipal();
  const review = await backend.dashboard.readOrder(principal);
  let attempted = false;
  backend.servicePorts.loadPurchaseOrderReview = async () => { attempted = true; throw new Error("store offline"); };
  const lotId = `LOT-HACK-${principal.sessionId}-${"c".repeat(12)}`;
  const job = await backend.dashboard.planLot(principal, { review, lotId, idempotencyKey: "due-date-offline-1" });
  assert.equal(job.ok, true, JSON.stringify(job.error));
  assert.equal(attempted, true);
  const [entry] = await entriesOf(backend, principal);
  assert.deepEqual([entry.dueDate, entry.dueDateSource], [null, "review_unavailable"]);
});

test("the due date is taken only from the review the plan names", async () => {
  const stored = (reviewFingerprint) => ({
    ok: true, review: { reviewFingerprint, result: { purchaseOrderDocument: { deliveryDate: "05-12-2026" } } },
  });
  const read = (loadPurchaseOrderReview, reference = { reviewId: "r", reviewFingerprint: "a".repeat(64) }) =>
    orderDueDate({ ...reference, ownerSessionId: "a".repeat(32), servicePorts: { loadPurchaseOrderReview } });
  assert.deepEqual(await read(async () => stored("a".repeat(64))), { dueDate: "2026-12-05", dueDateSource: "order_review" });
  const unavailable = { dueDate: null, dueDateSource: "review_unavailable" };
  assert.deepEqual(await read(async () => stored("b".repeat(64))), unavailable);
  assert.deepEqual(await read(async () => ({ ok: true, review: undefined })), unavailable);
  assert.deepEqual(await read(async () => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE" } })), unavailable);
  assert.deepEqual(await read(undefined), unavailable);
  assert.deepEqual(await read(async () => assert.fail("nothing to load"), {}), { dueDate: null, dueDateSource: "no_review" });
  const abort = Object.assign(new Error("stopped"), { name: "AbortError" });
  await assert.rejects(read(async () => { throw abort; }), abort);
});

// A planner over the real submission handler, whose stored draft reads back in the repository's shape.
function storedPlanner() {
  const backend = lotBackend();
  const principal = demoPrincipal();
  const rows = new Map();
  const getStoredJobSheet = async ({ jobId }) => rows.has(jobId) ? mapJobSheetFromBigQuery(rows.get(jobId)) : null;
  const sheet = {
    ...jobSheetFixture,
    order: { ...jobSheetFixture.order, orderId: "TEST-PO-1" },
    recommended: { ...jobSheetFixture.recommended, risk: { ...jobSheetFixture.recommended.risk, totalScrapKg: 9, scrapCost: 90 } },
    savings: { kg: 3, inr: 30 },
    evidence: [],
  };
  let prepared = 0;
  const submitJob = createJobSubmissionHandler({
    prepareJob: async ({ jobId, operatorFields, operatorItemConfirmation }) => {
      prepared += 1;
      const order = { ...sheet.order, orderId: operatorFields.orderId, itemCode: operatorItemConfirmation.itemCode };
      return { ok: true, jobSheet: { ...structuredClone(sheet), jobId, order } };
    },
    createDraftJobSheet: async ({ jobSheet, plantId, savingsCost, currency }) => {
      rows.set(jobSheet.jobId, mapJobSheetToBigQuery(jobSheet, { plantId, createdAt: "2026-12-01T05:00:00.000Z", savingsCost, currency }));
      return mapJobSheetFromBigQuery(rows.get(jobSheet.jobId));
    },
    getStoredJobSheet, draftPersistenceEnabled: true, storedJobLookupEnabled: true, plantId: "PLANT-01",
    store: new InMemoryIdempotencyStore({ leaseMs: 30_000 }), leaseMs: 30_000,
  });
  const deps = { ...backend.dashboard.deps(principal), submitJob };
  const fields = (overrides) => ({
    file: new File(["%PDF-1.4"], "order.pdf", { type: "application/pdf" }),
    orderId: "TEST-PO-1", paperType: "VIRGIN", paperSupplier: "SUPPLIER-TEST",
    confirmedItemCode: "SKU-TEST-42", confirmedQuantity: "100", shift: "DAY", runDate: "2026-12-01",
    ambientRhPct: "64", ambientTempC: "26", paperMoisturePct: "8.5", conditionsConfirmed: "true",
    ...Object.fromEntries(Object.entries(sheet.baseline.levers).map(([field, value]) => [field, String(value)])),
    ...overrides,
  });
  const plan = (overrides, idempotencyKey = "stored-plan-0001") => planLot({ fields: fields(overrides), idempotencyKey },
    { ...deps, purchaseOrderPolicy: { syntheticOnly: false, acceptRealOrders: true, extractionAdapterConfigured: true }, executionMode: "offline" });
  const job = (jobId) => getJob({ jobId }, {
    principal, lotRevisions: deps.lotRevisions, lookupStoredJobSheet: createStoredJobSheetLookup({ getStoredJobSheet }),
  });
  return { backend, principal, plan, job, prepared: () => prepared };
}

test("a plan retried after its index write failed is listed from the stored draft, equal to the job record", async () => {
  const context = storedPlanner();
  // An entry the index schema refuses stands in for a failed index write: the commit never happens.
  const store = context.backend.lotStore;
  let fail = true;
  context.backend.commandDeps.lotRevisions.store = {
    ...store,
    makeCurrent: (request) => store.makeCurrent(fail ? { ...request, plan: { ...request.plan, quantity: 0 } } : request),
  };
  const failed = await context.plan();
  assert.equal(failed.status, 503);
  assert.deepEqual(await entriesOf(context.backend, context.principal), []);

  fail = false;
  const retried = await context.plan();
  assert.equal(retried.ok, true, JSON.stringify(retried.error));
  assert.equal(context.prepared(), 1, "the retry reuses the stored draft");
  const [entry] = await entriesOf(context.backend, context.principal);
  assert.equal(entry.dueDateSource, "no_review");
  const { jobSheet } = await context.job(entry.jobId);
  const risk = ({ totalScrapPct, totalScrapKg, scrapCost, currency, primaryDefect }) =>
    ({ scrapPct: totalScrapPct, scrapKg: totalScrapKg, scrapCost, currency, primaryDefect });
  for (const side of ["baseline", "recommended"]) {
    assert.deepEqual(entry[side], { levers: jobSheet[side].levers, risk: risk(jobSheet[side].risk) }, side);
  }
  assert.deepEqual(entry.savings, jobSheet.savings);
  assert.deepEqual(entry.savings, { kg: 3, amount: 30, currency: "INR" });
  assert.equal(entry.quantity, jobSheet.order.quantity);

  // A further replay changes nothing.
  assert.equal((await context.plan()).ok, true);
  assert.deepEqual(await entriesOf(context.backend, context.principal), [entry]);
});

for (const { field, input, bound, value } of [
  { field: "orderId", input: "orderId", bound: 120, value: (length) => `TEST-${"9".repeat(length - 5)}` },
  { field: "itemCode", input: "confirmedItemCode", bound: 80, value: (length) => "K".repeat(length) },
]) {
  test(`${field} is planned and listed at ${bound} characters and refused before planning at ${bound + 1}`, async () => {
    const context = storedPlanner();
    const refused = await context.plan({ [input]: value(bound + 1) }, "length-over-0001");
    assert.equal(refused.error.code, "VALIDATION_ERROR");
    assert.deepEqual(refused.error.issues.map((issue) => [issue.field, issue.code]), [[field, "too_long"]]);
    assert.equal(context.prepared(), 0);
    assert.equal(context.backend.lotFirestore.docs.size, 0);

    const planned = await context.plan({ [input]: value(bound) }, "length-at-00001");
    assert.equal(planned.ok, true, JSON.stringify(planned.error));
    const [entry] = await entriesOf(context.backend, context.principal);
    assert.equal(entry[field], value(bound));
  });
}

test("a scrap percentage the job sheet does not carry stays absent in the entry", () => {
  const { totalScrapPct: _totalScrapPct, ...risk } = jobSheetFixture.baseline.risk;
  const side = { ...jobSheetFixture.baseline, risk };
  const fields = accountPlanFields({ ...jobSheetFixture, baseline: side, recommended: side }, { dueDate: null, dueDateSource: "no_review" });
  assert.deepEqual([fields.baseline.risk.scrapPct, fields.recommended.risk.scrapPct], [null, null]);
});
