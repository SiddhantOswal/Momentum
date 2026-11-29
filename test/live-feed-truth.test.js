// The live lot list shows only drafts that still wait and cards that were approved.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { planLot } from "../src/commands/plan-lot.js";
import { updateLotConditions } from "../src/commands/update-conditions.js";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { createLiveStore } from "../src/google-cloud/live-store.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";

const purchaseOrder = await readFile(new URL("./fixtures/synthetic_POs/PO1_ClientA_single_B1047.pdf", import.meta.url));
const authenticator = createHackathonDemoAuthenticator({
  mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true,
});
const AUDIENCE = "https://momentum.example";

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

async function floor({ status = "DRAFT" } = {}) {
  const firestore = fakeFirestore();
  const store = createFirestoreLotStore({ projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token" });
  const principal = authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal;
  const liveStore = createLiveStore();
  let view;
  await liveStore.watch((next) => { view = next; });
  const jobStatus = { value: status };
  const deps = {
    principal, signal: new AbortController().signal, liveStore,
    submitJob: async (input) => ({ ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId, status: jobStatus.value } }),
    hackathonAuth: { enabled: true }, demoMode: false, executionMode: "offline",
    purchaseOrderPolicy: { acceptRealOrders: false, extractionAdapterConfigured: false, syntheticOnly: false },
    lotRevisions: { enabled: true, enforceGuard: false, store },
  };
  const plan = (fields, key) => planLot({ fields: jobFields(fields), idempotencyKey: key }, context.deps);
  let context;
  const listed = () => view.lots.map((lot) => [lot.jobId, lot.status]);
  context = { deps, plan, listed, liveStore, jobStatus, events: () => view.events };
  return context;
}
const lotId = (context) => `LOT-HACK-${context.deps.principal.sessionId}-${"c".repeat(12)}`;

test("planning a lot again leaves only the new draft in the list", async () => {
  const context = await floor();
  await context.plan({ lotId: lotId(context) }, "feed-rev-one-01");
  const second = await context.plan({ lotId: lotId(context), paperMoisturePct: "10.8" }, "feed-rev-two-01");
  assert.deepEqual(context.listed(), [[second.jobSheet.jobId, "planned"]]);
});

test("a draft replaced by an edited condition leaves the list", async () => {
  const context = await floor();
  await context.plan({ lotId: lotId(context) }, "feed-edit-one-01");
  const saved = await updateLotConditions({
    lotId: lotId(context), body: { conditions: [{ field: "paperMoisturePct", value: 10.8, source: "typed" }] },
  }, context.deps);
  assert.equal(saved.ok, true, JSON.stringify(saved.error));
  assert.deepEqual(context.listed(), []);
});

test("a replayed plan that returns an approved job does not list it as waiting again", async () => {
  const context = await floor();
  const first = await context.plan({}, "feed-replay-01");
  await context.liveStore.publish({ lot: {
    lotId: first.jobSheet.jobId, jobId: first.jobSheet.jobId, orderId: "TEST-PO-1", itemCode: "SKU-TEST-42", quantity: 100, status: "approved",
  } });
  const events = context.events().length;
  context.jobStatus.value = "APPROVED";
  assert.equal((await context.plan({}, "feed-replay-01")).ok, true);
  assert.deepEqual(context.listed(), [[first.jobSheet.jobId, "approved"]]);
  assert.equal(context.events().length, events, "no second planned event");
});

test("a replayed plan whose draft was replaced does not list it again", async () => {
  const context = await floor();
  await context.plan({ lotId: lotId(context) }, "feed-old-one-01");
  const second = await context.plan({ lotId: lotId(context), paperMoisturePct: "10.8" }, "feed-new-one-01");
  const replay = await context.plan({ lotId: lotId(context) }, "feed-old-one-01");
  assert.equal(replay.revision.status, "SUPERSEDED");
  assert.deepEqual(context.listed(), [[second.jobSheet.jobId, "planned"]]);
});

test("retiring a lot that was never listed adds nothing", async () => {
  const context = await floor();
  assert.equal(await context.liveStore.retire("JOB-NEVER-LISTED"), true);
  assert.deepEqual(context.listed(), []);
});

test("a draft replaced between becoming current and being listed does not stay listed", async () => {
  const context = await floor();
  const publish = context.deps.liveStore.publish;
  let edited = false;
  context.deps.liveStore = {
    ...context.deps.liveStore,
    publish: async (record) => {
      if (!edited && record.lot) {
        edited = true;
        const saved = await updateLotConditions({
          lotId: lotId(context), body: { conditions: [{ field: "paperMoisturePct", value: 10.8, source: "typed" }] },
        }, context.deps);
        assert.equal(saved.ok, true, JSON.stringify(saved.error));
      }
      return publish(record);
    },
  };
  await context.plan({ lotId: lotId(context) }, "feed-race-01");
  assert.equal(edited, true);
  assert.deepEqual(context.listed(), []);
});

test("an approved card is not retired", async () => {
  const context = await floor();
  await context.liveStore.publish({ lot: {
    lotId: "JOB-APPROVED", jobId: "JOB-APPROVED", orderId: "TEST-PO-1", itemCode: "SKU-TEST-42", quantity: 100, status: "approved",
  } });
  await context.liveStore.retire("JOB-APPROVED");
  assert.deepEqual(context.listed(), [["JOB-APPROVED", "approved"]]);
});

test("replaying a replaced draft retires an entry that an earlier failure left listed", async () => {
  const context = await floor();
  const { retire } = context.deps.liveStore;
  context.deps.liveStore = { ...context.deps.liveStore, retire: async () => false };
  await context.plan({ lotId: lotId(context) }, "feed-missed-one-01");
  const second = await context.plan({ lotId: lotId(context), paperMoisturePct: "10.8" }, "feed-missed-two-01");
  assert.equal(context.listed().length, 2);
  context.deps.liveStore = { ...context.deps.liveStore, retire };
  await context.plan({ lotId: lotId(context) }, "feed-missed-one-01");
  assert.deepEqual(context.listed(), [[second.jobSheet.jobId, "planned"]]);
});

test("a draft approved before its plan was listed stays listed as approved", async () => {
  const context = await floor();
  const { store } = context.deps.lotRevisions;
  const publish = context.deps.liveStore.publish;
  let approved = false;
  context.deps.liveStore = {
    ...context.deps.liveStore,
    publish: async (record) => {
      if (!approved && record.lot) {
        approved = true;
        const jobId = record.lot.jobId;
        const { revisionFingerprint } = await store.getRevision({ jobId });
        assert.equal((await store.beginApproval({ jobId, revisionFingerprint })).ok, true);
        await store.finishApproval({ jobId, approved: true });
        await publish({ lot: { ...record.lot, status: "approved" } });
      }
      return publish(record);
    },
  };
  const planned = await context.plan({}, "feed-early-approval-01");
  assert.deepEqual(context.listed(), [[planned.jobSheet.jobId, "approved"]]);
});
