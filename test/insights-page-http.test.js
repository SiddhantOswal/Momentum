// GET /insights/page: each account reads its own latest plan, and one failed source stays in its section.
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { authorizeSupervisor } from "../src/commands/authorize.js";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { registerInsightsRoutes } from "../src/insights-routes.js";
import { InsightsPageResponseSchema, LatestPlanSchema } from "../src/insights/contracts.js";
import { buildInsightsSnapshot } from "../src/insights/snapshot.js";
import { createUserSessionAuth, SESSION_COOKIE } from "../src/user-session-auth.js";
import { planFields } from "./fixtures/account-plan.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { startIndexServer } from "./helpers/server.js";

const projectId = "prepagent-hack";
// 20:00 UTC on 1 December is already 2 December in Asia/Kolkata.
const NOW = Date.UTC(2026, 11, 1, 20, 0, 0);
const userSessionAuth = createUserSessionAuth({
  projectId,
  auth: {
    verifyIdToken: async () => { throw new Error("not used"); },
    createSessionCookie: async () => { throw new Error("not used"); },
    verifySessionCookie: async (uid) => {
      if (!["first", "second"].includes(uid)) throw new Error("unknown session");
      return {
        uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId, email: `${uid}@gmail.com`, email_verified: true,
        firebase: { sign_in_provider: "google.com" },
      };
    },
  },
});
const principalOf = async (uid) => (await userSessionAuth.authenticate(uid)).principal;

function setup({ lotRevisions, config = modelAcceptanceConfig, timeoutMs } = {}) {
  const firestore = fakeFirestore();
  const clock = { now: NOW - 3_600_000 };
  const store = createFirestoreLotStore({ projectId, fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token", now: () => clock.now });
  const revisions = lotRevisions ?? { enabled: true, store };
  const logged = [];
  const app = new Hono();
  const hackathonAuth = { enabled: false };
  registerInsightsRoutes(app, {
    async requireSupervisor(c) {
      const result = await authorizeSupervisor({
        method: c.req.method, path: c.req.path, sessionCookie: getCookie(c, SESSION_COOKIE), requestUrl: c.req.url,
      }, { userSessionAuth, hackathonAuth, isSameOrigin: () => true });
      if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
      c.set("principal", result.principal);
      return undefined;
    },
    commandResponse: (c, { status, ...body }) => c.json(body, body.ok ? 200 : status),
    commandContext: (c) => ({
      principal: c.get("principal"), signal: c.req.raw.signal, lotRevisions: revisions, modelAcceptanceConfig: config,
      now: () => NOW, log: (line) => logged.push(JSON.parse(line)),
      ...(timeoutMs ? { sectionTimeoutMs: timeoutMs } : {}),
    }),
  });
  const page = async (uid, query = "") => {
    const response = await app.request(`http://localhost/insights/page${query}`, {
      headers: uid ? { Cookie: `${SESSION_COOKIE}=${uid}` } : {},
    });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
  };
  /** Registers and lists one plan for the account, a minute after the one before. */
  async function plan(uid, n, fields = planFields()) {
    const { sessionId } = await principalOf(uid);
    const lotId = `LOT-USER-${sessionId}-${String(n).padStart(12, "0")}`;
    const jobId = `JOB-USER-${sessionId}-${String(n).padStart(40, "0")}`;
    clock.now += 60_000;
    await store.registerPending({ lotId, ownerSessionId: sessionId, jobId, requestFingerprint: "e".repeat(64), conditions: [] });
    await store.makeCurrent({ lotId, jobId, revisionFingerprint: "c".repeat(64), plan: fields });
    return { lotId, jobId, sessionId, plannedAt: new Date(clock.now).toISOString() };
  }
  return { firestore, store, clock, page, plan, logged };
}

test("the page returns the contract, with the latest plan and the model scores", async () => {
  const context = setup();
  const planned = await context.plan("first", 1);
  const { status, cache, body } = await context.page("first");
  assert.equal(status, 200);
  assert.equal(cache, "private, no-store");
  InsightsPageResponseSchema.parse(body);
  assert.deepEqual([body.version, body.generatedAt, body.timeZone, body.today],
    ["insights-page-v1", new Date(NOW).toISOString(), "Asia/Kolkata", "2026-12-02"]);
  assert.deepEqual(body.sections.latestPlan, { status: "ready", data: {
    ...planFields(), lotId: planned.lotId, jobId: planned.jobId, revisionNumber: 1, plannedAt: planned.plannedAt,
    status: "draft", approvedAt: null,
  } });
  assert.equal(body.sections.models.status, "ready");
  assert.equal(body.sections.models.data.split, modelAcceptanceConfig.splitId);
  assert.deepEqual(body.sections.models.data.rows, modelAcceptanceConfig.models.map(({ defect, r2, sampleCount }) =>
    ({ defect, r2, sampleCount, useClass: modelAcceptanceConfig.targetUse[defect].useClass })));
  // No history or job-card port is configured here (INS-05 and INS-07 report that as not_configured).
  for (const name of ["history", "jobCard"]) {
    assert.deepEqual(body.sections[name], { status: "unavailable", reason: "not_configured" }, name);
  }
  for (const name of ["softwareChecks", "photoAccuracy", "capacity"]) {
    assert.deepEqual(body.sections[name], { status: "unavailable", reason: "not_connected" }, name);
  }
  assert.throws(() => LatestPlanSchema.parse({ ...body.sections.latestPlan.data, ownerSessionId: planned.sessionId }));
});

test("each account reads only its own latest plan", async () => {
  const context = setup();
  const first = await context.plan("first", 1);
  assert.deepEqual((await context.page("second")).body.sections.latestPlan, { status: "empty", reason: "no_plan" });
  assert.equal((await context.page("second")).body.sections.models.status, "ready");
  const second = await context.plan("second", 2, planFields({ quantity: 700 }));
  const seenByFirst = (await context.page("first")).body.sections.latestPlan.data;
  const seenBySecond = (await context.page("second")).body.sections.latestPlan.data;
  assert.deepEqual([seenByFirst.jobId, seenByFirst.quantity], [first.jobId, 100]);
  assert.deepEqual([seenBySecond.jobId, seenBySecond.quantity], [second.jobId, 700]);
});

test("no session is 401 and no query parameter can name an account", async () => {
  const context = setup();
  const { sessionId } = await context.plan("first", 1);
  for (const uid of [undefined, "stranger"]) {
    const refused = await context.page(uid);
    assert.equal(refused.status, 401);
    assert.equal(refused.body.sections, undefined);
  }
  const named = await context.page("second", `?ownerSessionId=${sessionId}`);
  assert.equal(named.status, 400);
  assert.equal(named.body.error.code, "VALIDATION_ERROR");
  assert.equal(named.body.sections, undefined);
});

test("the card follows the newest visible revision through approval and replacement", async () => {
  const context = setup();
  const older = await context.plan("first", 1);
  const newer = await context.plan("first", 2);
  const latest = async () => (await context.page("first")).body.sections.latestPlan;

  await context.store.beginApproval({ jobId: older.jobId, revisionFingerprint: "c".repeat(64) });
  await context.store.finishApproval({ jobId: older.jobId, approved: true });
  assert.equal((await latest()).data.jobId, newer.jobId, "approving the older lot changes no card");

  await context.store.beginApproval({ jobId: newer.jobId, revisionFingerprint: "c".repeat(64) });
  assert.deepEqual([(await latest()).data.status, (await latest()).data.approvedAt], ["approving", null]);
  context.clock.now = NOW - 1_000;
  await context.store.finishApproval({ jobId: newer.jobId, approved: true });
  const approved = (await latest()).data;
  assert.deepEqual([approved.status, approved.approvedAt, approved.plannedAt],
    ["approved", new Date(NOW - 1_000).toISOString(), newer.plannedAt]);

  const third = await context.plan("first", 3);
  await context.store.saveConditions({
    lotId: third.lotId, ownerSessionId: third.sessionId, byRole: "Supervisor session",
    conditions: [{ field: "paperMoisturePct", value: 11, unit: "%", provenance: "operator_entry", sourceDetail: "typed", label: "Entered by operator", confirmed: false }],
  });
  assert.equal((await latest()).data.jobId, newer.jobId, "a superseded draft is skipped");
});

test("a replaced draft still on an older index is shown nowhere", async () => {
  const context = setup();
  const older = await context.plan("first", 1);
  const newer = await context.plan("first", 2);
  // Indexes written before replaced drafts were unlisted keep the entry; the revision decides.
  const name = [...context.firestore.docs.keys()].find((key) => key.endsWith(`/lot_revisions/${newer.jobId}`));
  const revision = context.firestore.docs.get(name);
  context.firestore.docs.set(name, { ...revision, fields: { ...revision.fields, status: { stringValue: "SUPERSEDED" } } });
  const { sections } = (await context.page("first")).body;
  assert.equal(sections.latestPlan.data.jobId, older.jobId);
  assert.equal(sections.delivery.data.jobId, older.jobId);
  assert.deepEqual(sections.planning.data.rows.map(({ jobId }) => jobId), [older.jobId]);
});

test("an account whose listed plans are all hidden has no plan to show", async () => {
  const context = setup();
  const planned = await context.plan("first", 1);
  const name = [...context.firestore.docs.keys()].find((key) => key.endsWith(`/lot_revisions/${planned.jobId}`));
  context.firestore.docs.delete(name);
  assert.deepEqual((await context.page("first")).body.sections.latestPlan, { status: "empty", reason: "no_plan" });
});

test("a failed or stalled plan read leaves the models section ready", async () => {
  const failing = setup({ lotRevisions: { enabled: true, store: createFirestoreLotStore({
    projectId, fetchImpl: fakeFirestore({ failReads: true }).fetchImpl, tokenProvider: async () => "token",
  }) } });
  const stalled = setup({ lotRevisions: { enabled: true, store: { getAccountPlans: () => new Promise(() => {}) } }, timeoutMs: 20 });
  for (const [context, code] of [[failing, "SERVICE_UNAVAILABLE"], [stalled, "SECTION_TIMEOUT"]]) {
    const { status, body } = await context.page("first");
    assert.equal(status, 200);
    assert.deepEqual(body.sections.latestPlan, { status: "unavailable", reason: "source_failed" });
    assert.equal(body.sections.models.status, "ready");
    // Planning reads the same index (INS-08), so it reports the same failure.
    assert.deepEqual(context.logged.sort((a, b) => a.section.localeCompare(b.section)),
      ["latestPlan", "planning"].map((section) => ({ event: "momentum_insights_section_failed", section, code })));
  }
});

test("without an accepted model set the scores are unavailable and the plan still shows", async () => {
  for (const config of [{ ...modelAcceptanceConfig, status: "blocked" }, { ...modelAcceptanceConfig, targetUse: undefined }]) {
    const context = setup({ config });
    await context.plan("first", 1);
    const { sections } = (await context.page("first")).body;
    assert.deepEqual(sections.models, { status: "unavailable", reason: "not_configured" });
    assert.equal(sections.latestPlan.status, "ready");
  }
});

test("without lot records or a verified account nothing is read", async () => {
  for (const lotRevisions of [{ enabled: false }, { enabled: true, store: undefined }]) {
    const { status, body } = await setup({ lotRevisions }).page("first");
    assert.equal(status, 503);
    assert.equal(body.error.code, "SERVICE_UNAVAILABLE");
  }
  const store = { getAccountPlans: () => assert.fail("read without a verified account") };
  const forged = { sessionId: (await principalOf("first")).sessionId };
  for (const principal of [undefined, forged]) {
    const result = await buildInsightsSnapshot({ principal }, { lotRevisions: { enabled: true, store }, modelAcceptanceConfig });
    assert.equal(result.status, 503);
  }
});

test("today turns over at midnight in Asia/Kolkata", async () => {
  const principal = await principalOf("first");
  const lotRevisions = { enabled: true, store: { getAccountPlans: async () => [] } };
  for (const [instant, today] of [["2026-12-01T18:29:59Z", "2026-12-01"], ["2026-12-01T18:30:00Z", "2026-12-02"]]) {
    const result = await buildInsightsSnapshot({ principal },
      { lotRevisions, modelAcceptanceConfig, now: () => Date.parse(instant) });
    assert.equal(result.today, today, instant);
  }
});

test("an entry whose revision belongs to another lot is skipped", async () => {
  const context = setup();
  const older = await context.plan("first", 1);
  const newer = await context.plan("first", 2);
  const store = {
    ...context.store,
    getRevision: async (request) => {
      const revision = await context.store.getRevision(request);
      return request.jobId === newer.jobId ? { ...revision, lotId: older.lotId } : revision;
    },
  };
  const result = await buildInsightsSnapshot({ principal: await principalOf("first") },
    { lotRevisions: { enabled: true, store }, modelAcceptanceConfig });
  assert.equal(result.sections.latestPlan.data.jobId, older.jobId);
});

test("a caller that stops waiting gets its own abort, not an unavailable section", async () => {
  const caller = new AbortController();
  const stopped = Object.assign(new Error("The caller stopped."), { name: "AbortError" });
  const store = { getAccountPlans: () => { caller.abort(stopped); return new Promise(() => {}); } };
  const logged = [];
  await assert.rejects(buildInsightsSnapshot({ principal: await principalOf("first"), signal: caller.signal },
    { lotRevisions: { enabled: true, store }, modelAcceptanceConfig, log: (line) => logged.push(line) }), stopped);
  assert.deepEqual(logged, []);
});

test("a caller that stops during the index read causes no revision read", async () => {
  const caller = new AbortController();
  const stopped = Object.assign(new Error("The caller stopped."), { name: "AbortError" });
  const reads = [];
  const store = {
    getAccountPlans: async () => { caller.abort(stopped); return [{ ...planFields(), jobId: "unread" }]; },
    getRevision: async ({ jobId }) => { reads.push(jobId); return null; },
  };
  await assert.rejects(buildInsightsSnapshot({ principal: await principalOf("first"), signal: caller.signal },
    { lotRevisions: { enabled: true, store }, modelAcceptanceConfig }), stopped);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(reads, []);
});

test("an aborted revision read fails its sections and is never read as a hidden plan", async () => {
  const stopped = Object.assign(new Error("The read stopped."), { name: "AbortError" });
  const store = {
    getAccountPlans: async () => [{ ...planFields(), jobId: "stopped" }],
    getRevision: async () => { throw stopped; },
  };
  const { sections } = await buildInsightsSnapshot({ principal: await principalOf("first") },
    { lotRevisions: { enabled: true, store }, modelAcceptanceConfig, log: () => {} });
  for (const name of ["latestPlan", "delivery", "planning"]) {
    assert.deepEqual(sections[name], { status: "unavailable", reason: "source_failed" }, name);
  }
});

test("a demo session reads its own index", async () => {
  const authenticator = createHackathonDemoAuthenticator({ mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true });
  const audience = "https://momentum.example";
  const { principal } = authenticator.authenticate(authenticator.issue(audience), audience);
  const asked = [];
  const store = { getAccountPlans: async ({ ownerSessionId }) => { asked.push(ownerSessionId); return []; } };
  const result = await buildInsightsSnapshot({ principal }, { lotRevisions: { enabled: true, store }, modelAcceptanceConfig });
  assert.equal(result.sections.latestPlan.status, "empty");
  assert.deepEqual(asked, [principal.sessionId]);
});

test("the server mounts the route behind its session check", async () => {
  const server = await startIndexServer({
    PATH: process.env.PATH, USTAAD_AUTHORIZATION_MODE: "HACKATHON_DEMO", USTAAD_DEMO_SESSION_SIGNING_KEY: "a".repeat(64),
    USTAAD_ENABLE_APPROVAL_AUDIT: "true", USTAAD_SYNTHETIC_ONLY: "true",
  });
  try {
    const origin = `http://127.0.0.1:${server.port}`;
    const anonymous = await fetch(`${origin}/insights/page`);
    assert.equal(anonymous.status, 401);
    const minted = await fetch(`${origin}/api/auth/demo-session`, { method: "POST", headers: { Origin: origin } });
    const signedIn = await fetch(`${origin}/insights/page`, { headers: { Cookie: minted.headers.get("set-cookie").split(";")[0] } });
    // Lot records are off on this server.
    assert.equal(signedIn.status, 503);
    assert.equal(signedIn.headers.get("cache-control"), "private, no-store");
    assert.equal((await signedIn.json()).error.message, "Insights are not available.");
  } finally {
    const exited = once(server.child, "exit");
    server.child.kill("SIGTERM");
    await exited;
  }
});
