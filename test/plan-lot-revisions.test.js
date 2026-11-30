import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { approveJob } from "../src/commands/approve-job.js";
import { authorizeSupervisor } from "../src/commands/authorize.js";
import { getCard } from "../src/commands/get-card.js";
import { getJob } from "../src/commands/get-job.js";
import { createJobCardService } from "../src/google-cloud/job-card-service.js";
import { mapJobSheetFromBigQuery, mapJobSheetToBigQuery } from "../src/bigquery-mapper.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { planLot } from "../src/commands/plan-lot.js";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { fromFirestoreFields } from "../src/google-cloud/firestore-rest.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { revisionFingerprint } from "../src/revision-fingerprint.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
const AUDIENCE = "https://momentum.example";

const purchaseOrder = await readFile(new URL("./fixtures/synthetic_POs/PO1_ClientA_single_B1047.pdf", import.meta.url));
const authenticator = createHackathonDemoAuthenticator({
  mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true,
});
const DOCS = "projects/prepagent-hack/databases/(default)/documents";

function jobFields(overrides = {}) {
  return {
    file: new File([purchaseOrder], "order.pdf", { type: "application/pdf" }),
    orderId: "TEST-PO-1", paperType: "VIRGIN", paperSupplier: "SUPPLIER-TEST",
    confirmedItemCode: "SKU-TEST-42", confirmedQuantity: "100", confirmedLineIndex: "1",
    shift: "DAY", runDate: "2026-10-15", ambientRhPct: "64", ambientTempC: "26", paperMoisturePct: "8.5",
    conditionsConfirmed: "true", sfSpeedMpm: "40", rollTempC: "165", gumApplication: "MED", gumViscositySec: "40",
    pastingPressure: "MED", dryingHours: "6", printSpeedSpm: "50",
    ...overrides,
  };
}

function setup({ enabled = true, failReads = false, submit, account } = {}) {
  const firestore = fakeFirestore({ failReads });
  const store = createFirestoreLotStore({
    projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token",
  });
  const principal = account ?? authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal;
  const seen = [];
  const read = (collection, id) => {
    const doc = firestore.docs.get(`${DOCS}/${collection}/${id}`);
    return doc ? fromFirestoreFields(doc.fields) : undefined;
  };
  const submitJob = async (input) => {
    seen.push(input);
    return submit
      ? submit(input, { read })
      : { ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId } };
  };
  const deps = {
    principal, signal: new AbortController().signal, submitJob,
    liveStore: { publish: async () => {}, retire: async () => {} },
    hackathonAuth: { enabled: !account }, demoMode: false, executionMode: "offline",
    purchaseOrderPolicy: { acceptRealOrders: false, extractionAdapterConfigured: false, syntheticOnly: false },
    lotRevisions: { enabled, enforceGuard: false, store },
  };
  const plan = (fields = jobFields(), key = "plan-key-0001") => planLot({ fields, idempotencyKey: key }, deps);
  return { firestore, principal, seen, read, plan, deps };
}

test("planning registers a PENDING revision first and makes it CURRENT after the draft is stored", async () => {
  let pendingBeforeSubmit;
  const context = setup({
    submit: async (input, { read }) => {
      const lotId = `LOT-HACK-${context.principal.sessionId}-${input.identity.keyHash.slice(0, 12)}`;
      pendingBeforeSubmit = read("lot_revisions", input.identity.jobId)?.status;
      assert.equal(read("lot_heads", lotId)?.stage, "planning");
      return { ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId } };
    },
  });
  const result = await context.plan();
  assert.equal(result.ok, true);
  assert.equal(pendingBeforeSubmit, "PENDING");
  const stored = context.read("lot_revisions", result.jobSheet.jobId);
  assert.equal(stored.status, "CURRENT");
  assert.equal(stored.number, 1);
  assert.deepEqual(result.revision, {
    lotId: stored.lotId, number: 1, fingerprint: stored.revisionFingerprint, status: "CURRENT",
  });
  assert.equal(stored.revisionFingerprint, revisionFingerprint({
    jobSheet: result.jobSheet, lotId: stored.lotId, number: 1, requestFingerprint: stored.requestFingerprint, conditions: stored.conditions,
  }));
  assert.deepEqual(stored.conditions.map((entry) => [entry.field, entry.value]), [
    ["runDate", "2026-10-15"], ["shift", "DAY"], ["ambientRhPct", 64], ["ambientTempC", 26], ["paperMoisturePct", 8.5],
  ]);
  assert.ok(stored.conditions.every((entry) => entry.provenance === "operator_entry" && entry.confirmed === true));
  assert.equal(context.read("lot_heads", stored.lotId).currentJobId, result.jobSheet.jobId);
});

test("POST /jobs freezes paper moisture planned at the example value with the example label, and refuses the label on any other value", async () => {
  const context = setup();
  const example = await context.plan(jobFields({ paperMoisturePct: "7.3", paperMoistureSource: "example" }), "key-example-01");
  assert.equal(example.ok, true, JSON.stringify(example.error));
  const moisture = context.read("lot_revisions", example.jobSheet.jobId).conditions.find(({ field }) => field === "paperMoisturePct");
  assert.deepEqual([moisture.value, moisture.sourceDetail, moisture.label, moisture.provenance], [7.3, "example", "Example value", "synthetic_example"]);
  const entered = await context.plan(jobFields({ paperMoisturePct: "8.5", paperMoistureSource: "confirmed" }), "key-entered-01");
  const own = context.read("lot_revisions", entered.jobSheet.jobId).conditions.find(({ field }) => field === "paperMoisturePct");
  assert.deepEqual([own.sourceDetail, own.label], ["confirmed", "Confirmed by operator"]);
  const seen = context.seen.length;
  for (const source of ["example", "weather"]) {
    const refused = await context.plan(jobFields({ paperMoisturePct: "8.5", paperMoistureSource: source }), `key-refused-${source}`);
    assert.equal(refused.ok, false, source);
    assert.equal(refused.error.issues.some(({ field }) => field === "paperMoistureSource"), true, source);
  }
  assert.equal(context.seen.length, seen, "a refused label plans nothing");
});

test("a second plan for the same lot with a changed condition replaces Rev 1", async () => {
  const context = setup();
  const lotId = `LOT-HACK-${context.principal.sessionId}-${"c".repeat(12)}`;
  const first = await context.plan(jobFields({ lotId }), "key-rev-one-01");
  const second = await context.plan(jobFields({ lotId, paperMoisturePct: "10.8" }), "key-rev-two-01");
  assert.equal(first.ok && second.ok, true);
  assert.equal(second.revision.number, 2);
  assert.equal(context.read("lot_revisions", first.jobSheet.jobId).status, "SUPERSEDED");
  assert.equal(context.read("lot_revisions", first.jobSheet.jobId).supersededBy, second.jobSheet.jobId);
  assert.equal(context.read("lot_revisions", second.jobSheet.jobId).status, "CURRENT");
  assert.notEqual(first.revision.fingerprint, second.revision.fingerprint);
});

test("a failed plan marks its revision FAILED and returns the original failure", async () => {
  const context = setup({ submit: async () => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "No model." } }) });
  const result = await context.plan();
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "SERVICE_UNAVAILABLE");
  const [revisionName] = [...context.firestore.docs.keys()].filter((name) => name.includes("/lot_revisions/"));
  assert.equal(fromFirestoreFields(context.firestore.docs.get(revisionName).fields).status, "FAILED");
});

test("a condition edited while the plan runs leaves the draft SUPERSEDED and the plan reports a conflict", async () => {
  const context = setup({
    submit: async (input) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      await context.deps.lotRevisions.store.saveConditions({
        lotId: `LOT-HACK-${context.principal.sessionId}-${input.identity.keyHash.slice(0, 12)}`,
        ownerSessionId: context.principal.sessionId, byRole: "Supervisor session",
        conditions: [{
          field: "paperMoisturePct", value: 10.8, unit: "%", provenance: "operator_entry", sourceDetail: "typed",
          label: "Entered by operator", confirmed: false,
        }],
      });
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId } };
    },
  });
  const result = await context.plan();
  assert.equal(result.ok, false);
  assert.equal(result.status, 409);
  const [name] = [...context.firestore.docs.keys()].filter((key) => key.includes("/lot_revisions/"));
  assert.equal(fromFirestoreFields(context.firestore.docs.get(name).fields).status, "SUPERSEDED");
});

test("a retry of the same request reuses the revision and returns the same fingerprint", async () => {
  const context = setup();
  const first = await context.plan();
  const retry = await context.plan();
  assert.equal(retry.revision.fingerprint, first.revision.fingerprint);
  assert.equal(retry.revision.number, 1);
  assert.equal(retry.revision.status, "CURRENT");
});

test("a retry after the draft was replaced reports the revision as SUPERSEDED, not an error", async () => {
  const context = setup();
  const first = await context.plan();
  await context.deps.lotRevisions.store.saveConditions({
    lotId: first.revision.lotId, ownerSessionId: context.principal.sessionId, byRole: "Supervisor session",
    conditions: [{
      field: "paperMoisturePct", value: 10.8, unit: "%", provenance: "operator_entry", sourceDetail: "typed",
      label: "Entered by operator", confirmed: false,
    }],
  });
  const retry = await context.plan();
  assert.equal(retry.ok, true);
  assert.equal(retry.revision.status, "SUPERSEDED");
});

test("an explicit lot ID must belong to the session and be well formed, and nothing is planned otherwise", async () => {
  const context = setup();
  const foreign = await context.plan(jobFields({ lotId: `LOT-HACK-${"f".repeat(32)}-${"b".repeat(12)}` }));
  assert.equal(foreign.ok, false);
  assert.equal(foreign.status, 403);
  const malformed = await context.plan(jobFields({ lotId: "LOT-1" }));
  assert.equal(malformed.ok, false);
  assert.equal(malformed.error.code, "VALIDATION_ERROR");
  assert.equal(context.seen.length, 0);
});

test("a Firestore outage stops the plan before any job is created", async () => {
  const context = setup({ failReads: true });
  const result = await context.plan();
  assert.equal(result.status, 503);
  assert.equal(result.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(context.seen.length, 0);
});

test("with lot revisions off, planning makes no lot records and returns no revision block", async () => {
  const context = setup({ enabled: false });
  const result = await context.plan(jobFields({ lotId: `LOT-HACK-${context.principal.sessionId}-${"c".repeat(12)}` }));
  assert.equal(result.ok, true);
  assert.equal("revision" in result, false);
  assert.equal(context.firestore.calls.length, 0);
});

test("a session without a demo principal plans as before and gets no revision", async () => {
  const context = setup();
  const result = await planLot({ fields: jobFields(), idempotencyKey: "plain-key-0001" }, {
    ...context.deps, principal: { uid: "supervisor" }, hackathonAuth: { enabled: false },
  });
  assert.equal(result.ok, true);
  assert.equal("revision" in result, false);
  assert.equal(context.firestore.calls.length, 0);
});

test("two lots planned with the same inputs get different jobs, with or without lot revisions", async () => {
  for (const enabled of [true, false]) {
    const context = setup({ enabled });
    const lotFor = (suffix) => `LOT-HACK-${context.principal.sessionId}-${suffix.repeat(12)}`;
    const first = await context.plan(jobFields({ lotId: lotFor("c") }), "plan-key-lot-c1");
    const second = await context.plan(jobFields({ lotId: lotFor("d") }), "plan-key-lot-d1");
    assert.equal(first.ok && second.ok, true);
    assert.notEqual(first.jobSheet.jobId, second.jobSheet.jobId);
    // The same inputs and the same key in one lot still name one job.
    const again = await context.plan(jobFields({ lotId: lotFor("d") }), "plan-key-lot-d1");
    assert.equal(again.jobSheet.jobId, second.jobSheet.jobId);
  }
});

test("one client key reused for a second lot carries a different request fingerprint", async () => {
  const context = setup({ enabled: false });
  const lotFor = (suffix) => `LOT-HACK-${context.principal.sessionId}-${suffix.repeat(12)}`;
  await context.plan(jobFields({ lotId: lotFor("c") }), "one-key-two-lots");
  await context.plan(jobFields({ lotId: lotFor("d") }), "one-key-two-lots");
  assert.equal(context.seen[0].identity.keyHash, context.seen[1].identity.keyHash);
  assert.notEqual(context.seen[0].identity.fingerprint, context.seen[1].identity.fingerprint);
});

test("a signed-in manager can plan, review, approve and read back an owned job card", async () => {
  const timestamp = "2026-10-12T10:15:00.000Z";
  const projectId = "prepagent-hack";
  const userSessionAuth = createUserSessionAuth({
    projectId,
    auth: {
      verifyIdToken: async () => { throw new Error("No ID token exchange in this test."); },
      createSessionCookie: async () => { throw new Error("No session creation in this test."); },
      verifySessionCookie: async (uid) => ({
        uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId, email: `${uid}@gmail.com`, email_verified: true,
        firebase: { sign_in_provider: "google.com" },
      }),
    },
  });
  const owner = await userSessionAuth.authenticate("owner");
  const stranger = await userSessionAuth.authenticate("stranger");
  assert.equal(owner.ok && stranger.ok, true);
  const withoutRevisions = setup({ account: owner.principal, enabled: false });
  assert.equal((await withoutRevisions.plan()).status, 503);
  assert.equal(withoutRevisions.seen.length, 0);
  const context = setup({ account: owner.principal });
  const first = await context.plan();
  assert.equal(first.ok, true);
  assert.match(first.revision.lotId, /^LOT-USER-/);
  const retry = await context.plan();
  assert.deepEqual(retry.revision, first.revision);
  const otherPlan = await planLot({ fields: jobFields(), idempotencyKey: "plan-key-0001" }, {
    ...context.deps, principal: stranger.principal,
  });
  assert.equal(otherPlan.ok, true);
  assert.notEqual(otherPlan.jobSheet.jobId, first.jobSheet.jobId);
  const foreignRevision = await planLot({
    fields: jobFields({ lotId: first.revision.lotId }), idempotencyKey: "foreign-update-key",
  }, { ...context.deps, principal: stranger.principal });
  assert.deepEqual([foreignRevision.status, foreignRevision.error.code], [404, "LOT_NOT_FOUND"]);

  const current = await context.plan(jobFields({
    lotId: first.revision.lotId, paperMoisturePct: "10.8",
  }), "changed-input-key");
  assert.equal(current.ok, true);
  const jobId = current.jobSheet.jobId;
  let stored = mapJobSheetFromBigQuery(mapJobSheetToBigQuery({
    ...current.jobSheet, status: "DRAFT", order: { ...current.jobSheet.order, orderId: "TEST-PO-1" },
  }, { plantId: "PLANT-01", createdAt: timestamp, savingsCost: current.jobSheet.savings.inr, currency: "INR" }));
  const objects = new Map();
  const cards = createJobCardService({
    repository: {
      get: async () => stored,
      approve: async ({ cardUri, supervisorPrincipal, correlationId }) => {
        stored = { ...stored, status: "APPROVED", cardUri, approvedAt: timestamp, approvalAudit: {
          jobId, actorUid: supervisorPrincipal.uid, action: "APPROVE", previousStatus: "DRAFT", newStatus: "APPROVED",
          decidedAt: timestamp, correlationId, decisionId: "577ad359-87dc-46fc-9340-8132f81c0058", cardUri,
        } };
        return { ok: true, data: stored };
      },
    },
    storage: {
      upload: async ({ name, bytes }) => {
        objects.set(name, bytes);
        return { name, generation: "1", gcsUri: `gs://prepagent-hack-data/${name}` };
      },
      download: async ({ name }) => ({ contentType: "application/pdf", bytes: objects.get(name) }),
      delete: async ({ name }) => { objects.delete(name); },
    },
    renderPdf: renderJobSheetPdf,
    bucket: "prepagent-hack-data",
    requireApprovalAudit: true,
  });
  const deps = {
    ...context.deps, userSessionAuth, executionMode: "live-service", modelAcceptanceConfig,
    lotRevisions: { ...context.deps.lotRevisions, enforceGuard: true },
    lookupStoredJobSheet: async () => ({ ok: true, jobSheet: stored }),
    servicePorts: cards, log: () => {}, now: () => Date.parse(timestamp),
    newCorrelationId: () => "bdd8cce3-6d05-4fc7-89a0-17fa06b73be4",
  };
  const readBack = await getJob({ jobId }, deps);
  assert.deepEqual(readBack.revision, current.revision);
  const denied = await getJob({ jobId }, {
    ...deps, principal: stranger.principal,
    lookupStoredJobSheet: async () => assert.fail("Read must stop before storage."),
  });
  assert.equal(denied.status, 404);
  const foreignApproval = await authorizeSupervisor({
    method: "POST", path: `/jobs/${jobId}/approve`, jobId, sessionCookie: "stranger",
  }, { userSessionAuth, isSameOrigin: () => true });
  assert.equal(foreignApproval.status, 404);
  assert.equal((await approveJob({
    jobId: first.jobSheet.jobId, body: { reviewConfirmed: true, revisionFingerprint: first.revision.fingerprint },
  }, deps)).error.code, "REVISION_SUPERSEDED");
  assert.equal((await approveJob({ jobId, body: {} }, deps)).error.code, "REVIEW_CONFIRMATION_REQUIRED");
  assert.equal((await approveJob({
    jobId, body: { reviewConfirmed: true, revisionFingerprint: "a".repeat(64) },
  }, deps)).error.code, "REVISION_FINGERPRINT_MISMATCH");
  assert.equal((await approveJob({
    jobId, body: { reviewConfirmed: true, revisionFingerprint: readBack.revision.fingerprint },
  }, { ...deps, principal: stranger.principal })).status, 404);
  assert.equal((await approveJob({
    jobId, body: { reviewConfirmed: true, revisionFingerprint: readBack.revision.fingerprint },
  }, { ...deps, modelAcceptanceConfig: undefined })).error.code, "MODEL_ACCEPTANCE_REQUIRED");
  assert.equal(context.read("lot_revisions", jobId).status, "CURRENT");
  assert.equal(objects.size, 0);

  const approved = await approveJob({ jobId, body: {
    reviewConfirmed: true, revisionFingerprint: readBack.revision.fingerprint,
  } }, deps);
  assert.equal(approved.ok, true, JSON.stringify(approved.error));
  assert.equal(approved.jobSheet.approvalAudit.actorUid, "owner");
  assert.equal(context.read("lot_revisions", jobId).status, "APPROVED");
  const card = await getCard({ jobId }, deps);
  assert.equal(card.ok, true, JSON.stringify(card.error));
  assert.equal(Buffer.from(card.bytes).toString("ascii", 0, 5), "%PDF-");
  assert.equal((await getCard({ jobId }, { ...deps, principal: stranger.principal })).ok, false);
});

test("typed humidity or temperature outside the plant's range plans nothing and says so", async () => {
  const context = setup();
  for (const [field, value] of [["ambientRhPct", "20"], ["ambientTempC", "60"]]) {
    const refused = await context.plan(jobFields({ [field]: value }), `key-range-${field}`);
    assert.equal(refused.ok, false, field);
    const issue = refused.error.issues.find((entry) => entry.field === field);
    assert.equal(issue?.code, "out_of_plant_range", field);
    assert.match(issue.message, /outside the plant's recorded range \(/);
  }
  assert.equal(context.seen.length, 0);
});
