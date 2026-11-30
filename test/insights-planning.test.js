// Delivery and planning on the insights snapshot: order, late state, day boundary, privacy and source failures.
import assert from "node:assert/strict";
import test from "node:test";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { InsightsPageResponseSchema } from "../src/insights/contracts.js";
import { buildInsightsSnapshot } from "../src/insights/snapshot.js";
import { planFields } from "./fixtures/account-plan.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";

// Midday in Asia/Kolkata on 2 December 2026.
const NOW = Date.parse("2026-12-02T06:30:00Z");
const authenticator = createHackathonDemoAuthenticator({
  mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true,
});
const AUDIENCE = "https://momentum.example";
const principal = () => authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal;
const due = (dueDate) => (dueDate ? { dueDate, dueDateSource: "order_review" } : { dueDate: null, dueDateSource: "not_on_order" });

function setup() {
  const firestore = fakeFirestore();
  const clock = { now: NOW - 86_400_000 };
  const store = createFirestoreLotStore({ projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token", now: () => clock.now });
  const account = principal();
  const { sessionId } = account;
  async function plan(n, fields = {}, { owner = sessionId, lot = n, at } = {}) {
    const lotId = `LOT-USER-${owner}-${String(lot).padStart(12, "0")}`;
    const jobId = `JOB-USER-${owner}-${String(n).padStart(40, "0")}`;
    clock.now = at ?? clock.now + 60_000;
    await store.registerPending({ lotId, ownerSessionId: owner, jobId, requestFingerprint: "e".repeat(64), conditions: [] });
    await store.makeCurrent({ lotId, jobId, revisionFingerprint: "c".repeat(64), plan: planFields(fields) });
    return { lotId, jobId, plannedAt: new Date(clock.now).toISOString() };
  }
  async function approve({ jobId }) {
    await store.beginApproval({ jobId, revisionFingerprint: "c".repeat(64) });
    await store.finishApproval({ jobId, approved: true });
  }
  async function read({ as = account, now = NOW, reader = store, logged = [] } = {}) {
    const result = await buildInsightsSnapshot({ principal: as }, {
      lotRevisions: { enabled: true, store: reader }, modelAcceptanceConfig, now: () => now,
      sectionTimeoutMs: 50, log: (line) => logged.push(JSON.parse(line)),
    });
    return InsightsPageResponseSchema.parse(result).sections;
  }
  return { store, clock, account, plan, approve, read };
}

test("rows run by due date, missing dates last, then planned time, then job ID", async () => {
  const context = setup();
  const undatedFirst = await context.plan(1, due(null));
  const later = await context.plan(2, due("2026-12-20"));
  const tiedOld = await context.plan(9, due("2026-12-05"));
  const at = context.clock.now + 60_000;
  const sameTimeHigh = await context.plan(7, due("2026-12-05"), { at });
  const sameTimeLow = await context.plan(3, due("2026-12-05"), { at });
  const undatedSecond = await context.plan(4, due(null));
  const overdue = await context.plan(5, due("2026-10-14"));
  const expected = [overdue, tiedOld, sameTimeLow, sameTimeHigh, later, undatedFirst, undatedSecond]
    .map((planned) => planned.jobId);
  // The index has an order of its own, so the rows are also read from a reversed list.
  const reversed = {
    ...context.store,
    getAccountPlans: async (request) => (await context.store.getAccountPlans(request)).toReversed(),
  };
  for (const reader of [context.store, reversed]) {
    const { planning } = await context.read({ reader });
    assert.deepEqual(planning.data.rows.map((row) => row.jobId), expected);
  }
});

test("a lot is late only once its due date is before today in Asia/Kolkata", async () => {
  const context = setup();
  await context.plan(1, due("2026-12-02"));
  for (const [instant, daysRemaining, late] of [
    ["2026-11-30T18:29:59Z", 2, false],
    ["2026-12-01T18:29:59Z", 1, false],
    ["2026-12-01T18:30:00Z", 0, false],
    ["2026-12-02T18:29:59Z", 0, false],
    ["2026-12-02T18:30:00Z", -1, true],
    ["2027-01-01T06:30:00Z", -30, true],
  ]) {
    const { delivery, planning } = await context.read({ now: Date.parse(instant) });
    for (const shown of [delivery.data, planning.data.rows[0]]) {
      assert.deepEqual([shown.daysRemaining, shown.late], [daysRemaining, late], instant);
    }
  }
});

test("a missing due date keeps its reason and is never counted or marked late", async () => {
  const context = setup();
  const sources = ["not_on_order", "review_unavailable", "no_review"];
  for (const [n, dueDateSource] of sources.entries()) await context.plan(n + 1, { dueDate: null, dueDateSource });
  const { delivery, planning } = await context.read({ now: Date.parse("2030-01-01T00:00:00Z") });
  assert.deepEqual(planning.data.rows.map((row) => [row.dueDate, row.dueDateSource, row.daysRemaining, row.late]),
    sources.map((source) => [null, source, null, null]));
  assert.deepEqual([delivery.data.dueDate, delivery.data.daysRemaining, delivery.data.late], [null, null, null]);
});

test("delivery is the latest visible plan, with its dates and no dispatch record", async () => {
  const context = setup();
  await context.plan(1, due("2026-12-01"));
  const latest = await context.plan(2, due("2026-12-09"));
  const expected = {
    dueDate: "2026-12-09", dueDateSource: "order_review", daysRemaining: 7, late: false,
    lotId: latest.lotId, jobId: latest.jobId, itemCode: "SKU-TEST-42", plannedAt: latest.plannedAt,
    status: "draft", approvedAt: null, dispatch: { status: "not_connected" },
  };
  assert.deepEqual((await context.read()).delivery, { status: "ready", data: expected });
  context.clock.now = NOW - 1_000;
  await context.approve(latest);
  assert.deepEqual((await context.read()).delivery.data,
    { ...expected, status: "approved", approvedAt: new Date(NOW - 1_000).toISOString() });
});

test("planning lists draft, approving and approved plans and leaves superseded ones out", async () => {
  const context = setup();
  const approved = await context.plan(1, due("2026-12-03"));
  await context.approve(approved);
  const approving = await context.plan(2, due("2026-12-04"));
  await context.store.beginApproval({ jobId: approving.jobId, revisionFingerprint: "c".repeat(64) });
  await context.plan(3, due("2026-12-05"), { lot: 3 });
  const draft = await context.plan(4, due("2026-12-06"), { lot: 3 });
  const { planning } = await context.read();
  assert.deepEqual(planning.data.rows.map((row) => [row.jobId, row.status]),
    [[approved.jobId, "approved"], [approving.jobId, "approving"], [draft.jobId, "draft"]]);
});

test("each account sees only its own lots, and only the contract fields", async () => {
  const context = setup();
  const other = principal();
  const mine = await context.plan(1, due("2026-12-03"));
  assert.deepEqual((await context.read({ as: other })).planning, { status: "empty", reason: "no_plan" });
  assert.deepEqual((await context.read({ as: other })).delivery, { status: "empty", reason: "no_plan" });
  const theirs = await context.plan(2, due("2026-12-04"), { owner: other.sessionId });
  const seen = await context.read();
  assert.deepEqual(seen.planning.data.rows.map((row) => row.jobId), [mine.jobId]);
  assert.equal(seen.delivery.data.jobId, mine.jobId);
  assert.deepEqual((await context.read({ as: other })).planning.data.rows.map((row) => row.jobId), [theirs.jobId]);
  assert.deepEqual(Object.keys(seen.planning.data.rows[0]).sort(),
    ["daysRemaining", "dueDate", "dueDateSource", "itemCode", "jobId", "late", "lotId", "plannedAt", "quantity", "status"]);
});

test("an unreadable or stalled index makes both sections unavailable", async () => {
  const context = setup();
  const failures = [
    async () => { throw Object.assign(new Error("down"), { code: "SERVICE_UNAVAILABLE" }); },
    () => new Promise(() => {}),
  ];
  for (const getAccountPlans of failures) {
    const sections = await context.read({ reader: { getAccountPlans } });
    for (const name of ["delivery", "planning"]) {
      assert.deepEqual(sections[name], { status: "unavailable", reason: "source_failed" }, name);
    }
    assert.equal(sections.models.status, "ready");
  }
});

test("an unreadable older revision withholds the list but not the latest lot's delivery", async () => {
  const context = setup();
  const older = await context.plan(1, due("2026-12-03"));
  const newer = await context.plan(2, due("2026-12-04"));
  for (const failing of [older, newer]) {
    const logged = [];
    const reader = {
      ...context.store,
      getRevision: async (request) => {
        if (request.jobId === failing.jobId) throw Object.assign(new Error("down"), { code: "SERVICE_UNAVAILABLE" });
        return context.store.getRevision(request);
      },
    };
    const sections = await context.read({ reader, logged });
    // A partial list would read as the whole of the account's planning.
    assert.deepEqual(sections.planning, { status: "unavailable", reason: "source_failed" });
    assert.equal(sections.delivery.status, failing === older ? "ready" : "unavailable");
    assert.ok(logged.some((line) => line.section === "planning"));
  }
});

test("one page load reads the index once and each revision once", async () => {
  const context = setup();
  await context.plan(1);
  await context.plan(2);
  const reads = [];
  const reader = {
    getAccountPlans: (request) => { reads.push("index"); return context.store.getAccountPlans(request); },
    getRevision: (request) => { reads.push(request.jobId); return context.store.getRevision(request); },
  };
  await context.read({ reader });
  assert.equal(reads.length, 3);
  assert.equal(new Set(reads).size, 3);
});
