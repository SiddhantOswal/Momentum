// account_plans/{ownerSessionId}: the latest planned lots of one account, written when a revision becomes current.
import assert from "node:assert/strict";
import test from "node:test";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { fromFirestoreFields } from "../src/google-cloud/firestore-rest.js";
import { AccountPlansDocSchema } from "../src/state-schemas.js";
import { planFields } from "./fixtures/account-plan.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";

const owner = "a".repeat(32);
const other = "f".repeat(32);
const NOW = Date.UTC(2026, 11, 1, 5, 0, 0);
const DOCS = "projects/prepagent-hack/databases/(default)/documents";
const lot = (n, session = owner) => `LOT-USER-${session}-${String(n).padStart(12, "0")}`;
const job = (n, session = owner) => `JOB-USER-${session}-${String(n).padStart(40, "0")}`;
const hex = (letter) => letter.repeat(64);

function setup() {
  const firestore = fakeFirestore();
  const clock = { now: NOW };
  const requests = [];
  const fetchImpl = (url, options) => {
    requests.push({ url: new URL(url), body: options?.body });
    return firestore.fetchImpl(url, options);
  };
  const store = createFirestoreLotStore({
    projectId: "prepagent-hack", fetchImpl, tokenProvider: async () => "token", now: () => clock.now,
  });
  const read = (collection, id) => {
    const doc = firestore.docs.get(`${DOCS}/${collection}/${id}`);
    return doc ? fromFirestoreFields(doc.fields) : undefined;
  };
  const register = (n, session = owner) => store.registerPending({
    lotId: lot(n, session), ownerSessionId: session, jobId: job(n, session), requestFingerprint: hex("e"), conditions: [],
  });
  const finish = (n, plan = planFields(), session = owner) => store.makeCurrent({
    lotId: lot(n, session), jobId: job(n, session), revisionFingerprint: hex("c"), plan,
  });
  const entries = () => store.getAccountPlans({ ownerSessionId: owner });
  return { firestore, requests, store, clock, read, register, finish, entries };
}

test("making a revision current lists it in the owner's index in the same commit", async () => {
  const context = setup();
  await context.register(1);
  context.clock.now = NOW + 60_000;
  const commits = () => context.firestore.calls.filter(({ path }) => path.endsWith(":commit")).length;
  const before = commits();
  assert.equal((await context.finish(1)).ok, true);
  assert.equal(commits() - before, 1);
  const stored = AccountPlansDocSchema.parse(context.read("account_plans", owner));
  assert.equal(stored.version, 0);
  assert.equal(Date.parse(stored.expiresAt) - (NOW + 60_000), 180 * 24 * 60 * 60 * 1000);
  assert.deepEqual(stored.entries, [{
    ...planFields(), lotId: lot(1), jobId: job(1), revisionNumber: 1, plannedAt: new Date(NOW).toISOString(),
  }]);
  assert.ok(context.firestore.docs.get(`${DOCS}/account_plans/${owner}`).fields.expiresAt.timestampValue, "the TTL field is a Timestamp");
});

test("the index is read inside the transaction that writes it", async () => {
  const context = setup();
  await context.register(1);
  const from = context.requests.length;
  await context.finish(1);
  const made = context.requests.slice(from);
  const reads = made.filter(({ url }) => url.pathname.endsWith(`/account_plans/${owner}`));
  const commit = made.find(({ url }) => url.pathname.endsWith(":commit"));
  assert.equal(reads.length, 1);
  assert.equal(reads[0].url.searchParams.get("transaction"), JSON.parse(commit.body).transaction);
});

test("head and revision records keep the fields an older release reads", async () => {
  const context = setup();
  await context.register(1);
  await context.finish(1);
  assert.deepEqual(Object.keys(context.read("lot_heads", lot(1))).sort(), [
    "conditionsFingerprint", "createdAt", "currentJobId", "currentRevision", "draftConditions", "expiresAt", "lotId",
    "orderRef", "ownerSessionId", "reviewId", "schemaVersion", "stage", "updatedAt", "version",
  ]);
  assert.deepEqual(Object.keys(context.read("lot_revisions", job(1))).sort(), [
    "approvedAt", "approvingLeaseExpiresAt", "conditions", "createdAt", "expiresAt", "jobId", "lotId", "number",
    "requestFingerprint", "revisionFingerprint", "schemaVersion", "status", "supersededBy", "supersededReason", "updatedAt",
  ]);
});

test("a replay and an approval leave the entry and its planned time as they were", async () => {
  const context = setup();
  await context.register(1);
  await context.finish(1);
  const first = context.read("account_plans", owner);
  context.clock.now = NOW + 3_600_000;
  assert.equal((await context.finish(1, planFields({ quantity: 999 }))).ok, true);
  await context.store.beginApproval({ jobId: job(1), revisionFingerprint: hex("c") });
  await context.store.finishApproval({ jobId: job(1), approved: true });
  assert.deepEqual(context.read("account_plans", owner), first);
});

test("an older request that finishes late does not become the latest plan", async () => {
  const context = setup();
  await context.register(1);
  context.clock.now = NOW + 1_000;
  await context.register(2);
  await context.finish(2);
  context.clock.now = NOW + 60_000;
  await context.finish(1);
  assert.deepEqual((await context.entries()).map(({ jobId }) => jobId), [job(2), job(1)]);
  assert.equal(context.read("account_plans", owner).version, 1);
});

test("the index keeps the newest twenty plans", async () => {
  const context = setup();
  for (let n = 1; n <= 21; n += 1) {
    context.clock.now = NOW + n * 1_000;
    await context.register(n);
    await context.finish(n);
  }
  const listed = (await context.entries()).map(({ jobId }) => jobId);
  assert.equal(listed.length, 20);
  assert.equal(listed[0], job(21));
  assert.equal(listed.at(-1), job(2));
});

test("a draft superseded by an edit while it was planned is not listed", async () => {
  const context = setup();
  const moisture = (value) => ({
    field: "paperMoisturePct", value, unit: "%", provenance: "operator_entry", sourceDetail: "typed",
    label: "Entered by operator", confirmed: false,
  });
  await context.store.registerPending({
    lotId: lot(1), ownerSessionId: owner, jobId: job(1), requestFingerprint: hex("e"), conditions: [moisture(8.5)],
  });
  context.clock.now = NOW + 5_000;
  await context.store.saveConditions({ lotId: lot(1), ownerSessionId: owner, conditions: [moisture(10.8)], byRole: "Supervisor session" });
  assert.deepEqual(await context.finish(1), { ok: false, code: "REVISION_SUPERSEDED" });
  assert.equal(context.read("account_plans", owner), undefined);
});

test("each account reads only its own index", async () => {
  const context = setup();
  await context.register(1);
  await context.finish(1);
  assert.deepEqual(await context.store.getAccountPlans({ ownerSessionId: other }), []);
  await context.register(2, other);
  await context.finish(2, planFields(), other);
  assert.deepEqual((await context.entries()).map(({ jobId }) => jobId), [job(1)]);
  assert.deepEqual((await context.store.getAccountPlans({ ownerSessionId: other })).map(({ jobId }) => jobId), [job(2, other)]);
  // A document filed under one account but naming another is a fault, not that account's list.
  const stored = context.firestore.docs.get(`${DOCS}/account_plans/${owner}`);
  const name = `${DOCS}/account_plans/${"b".repeat(32)}`;
  context.firestore.docs.set(name, { ...stored, name });
  await assert.rejects(context.store.getAccountPlans({ ownerSessionId: "b".repeat(32) }), { code: "SERVICE_UNAVAILABLE" });
  await assert.rejects(context.store.getAccountPlans({ ownerSessionId: "not-a-session" }), TypeError);
});

test("two plans of one account racing on the index are both listed", async () => {
  const context = setup();
  await context.register(1);
  context.clock.now = NOW + 1_000;
  await context.register(2);
  const commits = () => context.firestore.calls.filter(({ path }) => path.endsWith(":commit")).length;
  const before = commits();
  await Promise.all([context.finish(1), context.finish(2)]);
  assert.equal(commits() - before, 3, "one commit lost the race and was retried");
  assert.deepEqual((await context.entries()).map(({ jobId }) => jobId), [job(2), job(1)]);
});

test("a plan that cannot be listed is not made current", async () => {
  const context = setup();
  await context.register(1);
  await assert.rejects(context.finish(1, planFields({ dueDate: null })), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(context.read("lot_revisions", job(1)).status, "PENDING");
  assert.equal(context.read("account_plans", owner), undefined);
});
