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
  // A test sets `fault` to answer chosen requests with an error instead.
  const faults = {};
  const fetchImpl = async (url, options) => {
    const request = { url: new URL(url), body: options?.body };
    requests.push(request);
    return faults.fault?.(request) ?? firestore.fetchImpl(url, options);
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
  return { firestore, requests, faults, store, clock, read, register, finish, entries };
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

const moisture = (value) => ({
  field: "paperMoisturePct", value, unit: "%", provenance: "operator_entry", sourceDetail: "typed",
  label: "Entered by operator", confirmed: false,
});

// Revisions numbered `n` on a lot of the caller's choosing, each planned a second after the last.
function replanner(context) {
  const registerOn = (lotNumber, n, conditions = []) => {
    context.clock.now += 1_000;
    return context.store.registerPending({
      lotId: lot(lotNumber), ownerSessionId: owner, jobId: job(n), requestFingerprint: hex("e"), conditions,
    });
  };
  const finishOn = (lotNumber, n, plan = planFields()) =>
    context.store.makeCurrent({ lotId: lot(lotNumber), jobId: job(n), revisionFingerprint: hex("c"), plan });
  const planOn = async (lotNumber, n, conditions) => {
    await registerOn(lotNumber, n, conditions);
    return finishOn(lotNumber, n);
  };
  const edit = (lotNumber, value) => context.store.saveConditions({
    lotId: lot(lotNumber), ownerSessionId: owner, conditions: [moisture(value)], byRole: "Supervisor session",
  });
  const beginApproval = (n) => context.store.beginApproval({ jobId: job(n), revisionFingerprint: hex("c") });
  const listed = async () => (await context.entries()).map(({ jobId }) => jobId);
  return { registerOn, finishOn, planOn, edit, beginApproval, listed };
}

test("an approved lot stays listed through twenty and more re-plans of another lot", async () => {
  const context = setup();
  const { planOn, beginApproval, listed } = replanner(context);
  await planOn(1, 1);
  await beginApproval(1);
  await context.store.finishApproval({ jobId: job(1), approved: true });
  for (let n = 2; n <= 26; n += 1) await planOn(2, n);
  assert.deepEqual(await listed(), [job(26), job(1)]);
});

test("a re-plan takes the replaced draft off the list in the same commit", async () => {
  const context = setup();
  const { planOn, registerOn, finishOn, listed } = replanner(context);
  await planOn(1, 1);
  await registerOn(1, 2);
  const from = context.requests.length;
  await finishOn(1, 2);
  const made = context.requests.slice(from);
  assert.equal(made.filter(({ url }) => url.pathname.endsWith(":commit")).length, 1);
  assert.equal(made.filter(({ url }) => url.pathname.includes("/account_plans/")).length, 1);
  assert.deepEqual(await listed(), [job(2)]);
});

test("a re-plan that brings no entry still unlists the draft it replaces", async () => {
  const context = setup();
  const { planOn, registerOn, finishOn, listed } = replanner(context);
  await planOn(1, 1);
  await registerOn(1, 2);
  await finishOn(1, 2, null);
  assert.deepEqual(await listed(), []);
});

test("a condition edit frees the superseded draft's place in one commit, reading only the index", async () => {
  const context = setup();
  const { planOn, edit, listed } = replanner(context);
  await planOn(1, 1, [moisture(8.5)]);
  await planOn(2, 2);
  const from = context.requests.length;
  await edit(1, 10.8);
  const made = context.requests.slice(from);
  const commit = JSON.parse(made.find(({ url }) => url.pathname.endsWith(":commit")).body);
  const reads = made.filter(({ url }) => url.pathname.includes("/account_plans/"));
  assert.equal(reads.length, 1);
  assert.equal(reads[0].url.searchParams.get("transaction"), commit.transaction);
  assert.equal(commit.writes.length, 3, "head, revision and index");
  assert.deepEqual(await listed(), [job(2)]);
});

test("an edit that supersedes nothing leaves the index unread", async () => {
  const context = setup();
  const { planOn, edit } = replanner(context);
  await planOn(1, 1, [moisture(8.5)]);
  const from = context.requests.length;
  await edit(1, 8.5);
  assert.equal(context.requests.slice(from).some(({ url }) => url.pathname.includes("/account_plans/")), false);
});

test("a full index of twenty keeps its oldest plan when another draft is replaced", async () => {
  const context = setup();
  const { planOn, edit, listed } = replanner(context);
  for (let n = 1; n <= 19; n += 1) await planOn(n, n);
  await planOn(20, 20, [moisture(8.5)]);
  await edit(20, 10.8);
  assert.equal((await listed()).length, 19);
  await planOn(20, 21, [moisture(10.8)]);
  await planOn(20, 22, [moisture(10.8)]);
  assert.equal((await listed()).length, 20);
  assert.equal((await listed()).at(-1), job(1));
});

test("an approval under way keeps its place, and loses it only if it fails after a re-plan", async () => {
  for (const approved of [true, false]) {
    const context = setup();
    const { planOn, beginApproval, listed } = replanner(context);
    await planOn(1, 1);
    await beginApproval(1);
    await planOn(1, 2);
    assert.deepEqual(await listed(), [job(2), job(1)], "approving");
    await context.store.finishApproval({ jobId: job(1), approved });
    assert.deepEqual(await listed(), approved ? [job(2), job(1)] : [job(2)]);
  }
});

test("a failed approval with no newer plan leaves the draft listed", async () => {
  const context = setup();
  const { planOn, beginApproval, listed } = replanner(context);
  await planOn(1, 1);
  await beginApproval(1);
  await context.store.finishApproval({ jobId: job(1), approved: false });
  assert.deepEqual(await listed(), [job(1)]);
});

test("an index that still lists a replaced draft reads and updates as before", async () => {
  const context = setup();
  const { planOn, listed } = replanner(context);
  await planOn(1, 1);
  // Written before replaced drafts were unlisted: the revision is superseded and its entry remains.
  const name = `${DOCS}/lot_revisions/${job(1)}`;
  const revision = context.firestore.docs.get(name);
  context.firestore.docs.set(name, { ...revision, fields: { ...revision.fields, status: { stringValue: "SUPERSEDED" } } });
  assert.deepEqual(await listed(), [job(1)]);
  assert.equal((await planOn(1, 2)).ok, true);
  assert.deepEqual(await listed(), [job(2), job(1)]);
});

test("a superseding edit is not saved when the index cannot be read as written", async () => {
  const context = setup();
  const { planOn, edit } = replanner(context);
  await planOn(1, 1, [moisture(8.5)]);
  const name = `${DOCS}/account_plans/${owner}`;
  const index = context.firestore.docs.get(name);
  context.firestore.docs.set(name, { ...index, fields: { ...index.fields, extra: { stringValue: "later field" } } });
  await assert.rejects(edit(1, 10.8), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(context.read("lot_revisions", job(1)).status, "CURRENT");
  assert.equal(context.read("lot_heads", lot(1)).draftConditions[0].value, 8.5);
});

const failure = (status) => Response.json({ error: { status } }, { status: status === "ABORTED" ? 409 : 503 });
const indexRead = ({ url }) => url.pathname.endsWith(`/account_plans/${owner}`);
const indexCommit = ({ url, body }) => url.pathname.endsWith(":commit") && body.includes("/account_plans/");

for (const { name, inject } of [
  { name: "the index cannot be read", inject: (context) => {
    context.faults.fault = (request) => indexRead(request) ? failure("UNAVAILABLE") : undefined;
  } },
  { name: "the stored index fails its schema", inject: (context) => {
    const path = `${DOCS}/account_plans/${owner}`;
    const index = context.firestore.docs.get(path);
    context.firestore.docs.set(path, { ...index, fields: { ...index.fields, extra: { stringValue: "later field" } } });
  } },
  { name: "the index commit fails", inject: (context) => {
    context.faults.fault = (request) => indexCommit(request) ? failure("UNAVAILABLE") : undefined;
  } },
  { name: "the index commit keeps losing its race", inject: (context) => {
    context.faults.fault = (request) => indexCommit(request) ? failure("ABORTED") : undefined;
  } },
]) {
  test(`a failed approval of a replaced draft is released when ${name}`, async () => {
    const context = setup();
    const { planOn, beginApproval } = replanner(context);
    await planOn(1, 1);
    await beginApproval(1);
    await planOn(1, 2);
    inject(context);
    const settled = await context.store.finishApproval({ jobId: job(1), approved: false });
    assert.deepEqual(settled, { ok: true, replaced: true, unlisted: false });
    const revision = context.read("lot_revisions", job(1));
    assert.deepEqual([revision.status, revision.supersededBy, revision.approvingLeaseExpiresAt], ["SUPERSEDED", job(2), null]);
    assert.deepEqual(context.read("account_plans", owner).entries.map(({ jobId }) => jobId), [job(2), job(1)]);
  });
}

test("a release that itself cannot be committed still fails", async () => {
  const context = setup();
  const { planOn, beginApproval } = replanner(context);
  await planOn(1, 1);
  await beginApproval(1);
  await planOn(1, 2);
  context.faults.fault = ({ url }) => url.pathname.endsWith(":commit") ? failure("UNAVAILABLE") : undefined;
  await assert.rejects(context.store.finishApproval({ jobId: job(1), approved: false }), { code: "SERVICE_UNAVAILABLE" });
  assert.equal(context.read("lot_revisions", job(1)).status, "APPROVING");
});

test("superseding a revision the index does not list leaves the index unwritten", async () => {
  const context = setup();
  const { planOn, registerOn, finishOn, edit } = replanner(context);
  await planOn(1, 1);
  await registerOn(2, 2, [moisture(8.5)]);
  await finishOn(2, 2, null);
  const before = context.read("account_plans", owner);
  const from = context.requests.length;
  await edit(2, 10.8);
  const commit = context.requests.slice(from).find(({ url }) => url.pathname.endsWith(":commit"));
  assert.equal(context.read("lot_revisions", job(2)).status, "SUPERSEDED");
  assert.equal(JSON.parse(commit.body).writes.length, 2, "head and revision");
  assert.deepEqual(context.read("account_plans", owner), before);
});

test("releasing a replaced draft that was never listed writes only the revision", async () => {
  const context = setup();
  const { planOn, registerOn, finishOn, beginApproval } = replanner(context);
  await registerOn(1, 1);
  await finishOn(1, 1, null);
  await beginApproval(1);
  await planOn(1, 2);
  const from = context.requests.length;
  assert.deepEqual(await context.store.finishApproval({ jobId: job(1), approved: false }), { ok: true, replaced: true });
  assert.equal(context.requests.slice(from).filter(({ url }) => url.pathname.endsWith(":commit")).length, 1);
});
