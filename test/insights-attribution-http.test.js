// GET /insights/attribution: an owned stored job, BigQuery alone, one query per job.
import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { createAccountQueryLimit } from "../src/account-query-limit.js";
import { authorizeSupervisor } from "../src/commands/authorize.js";
import { createRiskAttributionService, EXPLAIN_COLUMNS } from "../src/google-cloud/risk-evidence-service.js";
import { registerInsightsRoutes } from "../src/insights-routes.js";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { READ_FAILURE_CACHE_MS } from "../src/shared-read.js";
import { createStoredJobSheetLookup } from "../src/stored-job-sheet-lookup.js";
import { createUserSessionAuth, SESSION_COOKIE } from "../src/user-session-auth.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { startIndexServer } from "./helpers/server.js";

const projectId = "prepagent-hack";
const userSessionAuth = createUserSessionAuth({ projectId, auth: {
  verifyIdToken: async () => assert.fail("Expected a session cookie."),
  createSessionCookie: async () => assert.fail("Expected an existing session."),
  verifySessionCookie: async (uid) => ({
    uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId, email: `${uid}@university.edu.sg`,
    email_verified: true, firebase: { sign_in_provider: "google.com" },
  }),
} });
const jobFor = async (uid, n = 1) =>
  `JOB-USER-${(await userSessionAuth.authenticate(uid)).principal.sessionId}-${String(n).padStart(40, "0")}`;

const RATES = jobSheetFixture.recommended.risk.ratesPct;
const bqRows = (rates = RATES, defects = Object.keys(rates)) => defects.map((defect, index) =>
  [defect, rates[defect], 1.5, 1, "ambient_rh_pct", -0.25 - index]);
const bqResponse = (rows) => ({
  jobComplete: true, schema: { fields: EXPLAIN_COLUMNS.map((name) => ({ name })) },
  rows: rows.map((row) => ({ f: row.map((v) => ({ v: String(v) })) })),
});

const sheet = (jobId, overrides = {}) => ({
  ...jobSheetFixture, jobId, order: { ...jobSheetFixture.order, orderId: "TEST-PO-1", sourcePoNumber: "PO-1" },
  createdAt: "2026-11-30T00:00:00.000Z", plantId: "PLANT-01", evidence: [],
  savings: { kg: 0, amount: 0, currency: "INR" }, status: "DRAFT", approvedAt: null, cardUri: null, ...overrides,
});

// Everything is switched on, Gemini included, so a model call or budget reservation would show up as a request.
const ENV = {
  PROJECT_ID: projectId, BUCKET: "prepagent-hack-data", USTAAD_AUTH_MODE: "FIREBASE_SESSION", USTAAD_SYNTHETIC_ONLY: "true",
  USTAAD_ENABLE_RISK_PREDICTION: "true", USTAAD_ENABLE_LIVE_MODEL_CALLS: "true", USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
  GEMINI_BUDGET_LIMITS: JSON.stringify({ pool: "live", dayLimit: 300, sessionDayLimit: 40, ipDayLimit: 120, minuteLimit: 20, sessionMinuteLimit: 6 }),
};

function setup({ env = ENV, rows = bqRows(), queryStatus = 200, config = modelAcceptanceConfig, accountQueryLimit } = {}) {
  const requests = [];
  const bigquery = { rows, status: queryStatus };
  const servicePorts = createConfiguredServicePorts({
    env, modelConfig: { modelCallsEnabled: true, testModel: "test", location: "asia-south1" },
    tokenProvider: async () => "token",
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined });
      return Response.json(bqResponse(bigquery.rows), { status: bigquery.status });
    },
  });
  const jobs = new Map();
  const reads = [];
  const lookupStoredJobSheet = createStoredJobSheetLookup({ testOnly: true, getStoredJobSheet: async ({ jobId }) => {
    reads.push(jobId);
    return jobs.get(jobId) ?? null;
  } });
  const app = new Hono();
  registerInsightsRoutes(app, {
    async requireSupervisor(c) {
      const result = await authorizeSupervisor({
        method: c.req.method, path: c.req.path, sessionCookie: getCookie(c, SESSION_COOKIE), requestUrl: c.req.url,
      }, { userSessionAuth, hackathonAuth: { enabled: false }, isSameOrigin: () => true });
      if (!result.ok) return c.json({ ok: false, error: result.error }, result.status);
      c.set("principal", result.principal);
      return undefined;
    },
    commandResponse: (c, { status, ...body }) => c.json(body, body.ok ? 200 : status ?? 503),
    commandContext: (c) => ({
      principal: c.get("principal"), signal: c.req.raw.signal, servicePorts, lookupStoredJobSheet, modelAcceptanceConfig: config,
      accountQueryLimit,
    }),
  });
  const get = async (uid, query) => {
    const response = await app.request(`http://localhost/insights/attribution${query}`, {
      headers: uid ? { Cookie: `${SESSION_COOKIE}=${uid}` } : {},
    });
    return { status: response.status, cache: response.headers.get("cache-control"),
      retryAfter: response.headers.get("retry-after"), body: await response.json() };
  };
  return { get, jobs, reads, requests, bigquery, servicePorts };
}

async function planned(context, uid = "first", overrides, n) {
  const jobId = await jobFor(uid, n);
  context.jobs.set(jobId, sheet(jobId, overrides));
  return jobId;
}

test("an owned job is explained from its stored plan with one bounded BigQuery query and no Gemini", async () => {
  const context = setup();
  const jobId = await planned(context, "first", {
    recommended: { ...jobSheetFixture.recommended, levers: { ...jobSheetFixture.recommended.levers, rollTempC: 171 } },
  });
  const { status, cache, body } = await context.get("first", `?jobId=${jobId}`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(cache, "private, no-store");
  assert.deepEqual([body.jobId, body.source, body.settings, body.rows.length], [jobId, "bigquery-ml", "recommended", 5]);
  assert.deepEqual(body.rows[0], { defect: "WARP", predictedPct: 2, typicalPct: 1.5, driverRank: 1,
    driver: "ambient_rh_pct", attributionPts: -0.25, lowConfidence: false });
  assert.equal(context.requests.length, 1);
  const [request] = context.requests;
  assert.match(request.url, /^https:\/\/bigquery\.googleapis\.com\//);
  assert.match(request.body.query, /ML\.EXPLAIN_PREDICT/);
  assert.equal(request.body.maximumBytesBilled, String(80 * 1024 * 1024));
  const sent = Object.fromEntries(request.body.queryParameters.map((p) => [p.name, p.parameterValue.value]));
  assert.equal(sent.roll_temp_c, "171", "the recommended levers are explained");
  assert.equal(sent.item_code, jobSheetFixture.order.itemCode);
});

test("a repeated request is served from the cache, and another job is queried", async () => {
  const context = setup();
  const first = await planned(context);
  const other = await planned(context, "first", {}, 2);
  const one = await context.get("first", `?jobId=${first}`);
  const again = await context.get("first", `?jobId=${first}`);
  assert.deepEqual(again.body, one.body);
  assert.deepEqual([context.requests.length, context.reads.length], [1, 1]);
  assert.equal((await context.get("first", `?jobId=${other}`)).body.jobId, other);
  assert.equal(context.requests.length, 2);
});

test("another account gets the same 404 as a missing job, even for a cached one", async () => {
  const context = setup();
  const jobId = await planned(context);
  assert.equal((await context.get("first", `?jobId=${jobId}`)).status, 200);
  const reads = context.reads.length;
  const foreign = await context.get("second", `?jobId=${jobId}`);
  const missing = await context.get("second", `?jobId=${await jobFor("second", 9)}`);
  const shared = await context.get("second", "?jobId=JOB-TEST-42");
  for (const refused of [foreign, shared]) assert.deepEqual(refused, missing);
  assert.equal(missing.status, 404);
  assert.equal(context.requests.length, 1);
  assert.deepEqual(context.reads.slice(reads), [await jobFor("second", 9)], "a foreign job is never read");
});

test("no session is 401 and only jobId is accepted", async () => {
  const context = setup();
  const jobId = await planned(context);
  assert.equal((await context.get(undefined, `?jobId=${jobId}`)).status, 401);
  for (const query of ["", "?jobId=", `?jobId=${jobId}&settings=planned`]) {
    const refused = await context.get("first", query);
    assert.equal(refused.status, 400, query);
    assert.equal(refused.body.error.code, "VALIDATION_ERROR", query);
  }
  assert.equal(context.reads.length, 0);
});

test("a record in another currency is refused without a query", async () => {
  const context = setup();
  const jobId = await planned(context, "first", { savings: { kg: 0, amount: 0, currency: "USD" } });
  const { status, body } = await context.get("first", `?jobId=${jobId}`);
  assert.equal(status, 409);
  assert.equal(body.error.code, "CONFLICT");
  assert.equal(context.requests.length, 0);
});

test("abstain targets and Print without ink are dropped, and advisory targets are marked", async () => {
  const targetUse = Object.fromEntries(Object.keys(RATES).map((defect) =>
    [defect, { useClass: "optimizer", reason: "test" }]));
  targetUse.STRENGTH = { useClass: "abstain", reason: "test" };
  targetUse.CRACK = { useClass: "advisory", reason: "test" };
  const { STRENGTH, ...ratesPct } = RATES;
  const context = setup({ rows: bqRows(RATES, ["WARP", "DELAM", "STRENGTH", "CRACK"]) });
  const jobId = await planned(context, "first", {
    order: { ...jobSheetFixture.order, orderId: "TEST-PO-1", inkColors: 0 },
    recommended: { ...jobSheetFixture.recommended, risk: { ...jobSheetFixture.recommended.risk, ratesPct, targetUse } },
  });
  const { status, body } = await context.get("first", `?jobId=${jobId}`);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(body.rows.map((row) => [row.defect, row.lowConfidence]),
    [["WARP", false], ["DELAM", false], ["CRACK", true]]);
});

test("a prediction that differs from the stored plan, or a BigQuery failure, is 503 and kept only briefly", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  for (const broken of [{ rows: bqRows({ ...RATES, WARP: RATES.WARP + 0.002 }) }, { rows: bqRows(RATES, ["WARP"]) }, { status: 500 }]) {
    const context = setup();
    Object.assign(context.bigquery, broken);
    const jobId = await planned(context);
    const failed = await context.get("first", `?jobId=${jobId}`);
    assert.equal(failed.status, 503);
    assert.equal(failed.body.error.code, "SERVICE_UNAVAILABLE");
    assert.equal(failed.body.rows, undefined);
    Object.assign(context.bigquery, { rows: bqRows(), status: 200 });
    assert.equal((await context.get("first", `?jobId=${jobId}`)).status, 503);
    assert.deepEqual([context.requests.length, context.reads.length], [1, 1]);
    clock += READ_FAILURE_CACHE_MS;
    assert.equal((await context.get("first", `?jobId=${jobId}`)).status, 200);
    assert.equal(context.requests.length, 2);
  }
});

test("only a request that starts a read counts against the account limit", async () => {
  const accountQueryLimit = createAccountQueryLimit({ limits: { perHour: 1, perDay: 5 } });
  const context = setup({ accountQueryLimit });
  const first = await planned(context);
  const other = await planned(context, "first", {}, 2);
  for (let i = 0; i < 3; i += 1) assert.equal((await context.get("first", `?jobId=${first}`)).status, 200);
  const refused = await context.get("first", `?jobId=${other}`);
  assert.deepEqual([refused.status, refused.body.error.code], [429, "ACCOUNT_QUERY_LIMIT"]);
  assert.ok(Number(refused.retryAfter) > 0);
  assert.deepEqual([context.requests.length, context.reads.length], [1, 1]);
  assert.equal((await context.get("first", `?jobId=${first}`)).status, 200, "a cached job stays readable");
});

test("a presenter exempt from the limit is never refused", async () => {
  const context = setup({ accountQueryLimit: createAccountQueryLimit({ limits: { perHour: 1, perDay: 1 }, isExempt: () => true }) });
  for (const n of [1, 2, 3]) {
    assert.equal((await context.get("first", `?jobId=${await planned(context, "first", {}, n)}`)).status, 200);
  }
});

test("requests for one job share the read in flight, and one leaving does not fail the others", async () => {
  const queries = [];
  let admitted = 0;
  const explain = createRiskAttributionService({ modelAcceptance: modelAcceptanceConfig,
    bigquery: { query: ({ signal }) => new Promise((resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
      queries.push(resolve);
    }) } });
  const { order, conditions, recommended } = sheet("unused");
  const loadPlan = async () => ({ ok: true, plan: { order: { ...order }, conditions, ...recommended } });
  const admit = () => { admitted += 1; };
  const leaving = new AbortController();
  const first = explain({ jobId: "a", loadPlan, admit, signal: leaving.signal });
  const left = assert.rejects(first, /left/);
  const second = explain({ jobId: "a", loadPlan, admit });
  await setImmediate();
  leaving.abort(new Error("left"));
  await left;
  assert.equal(queries.length, 1);
  queries[0](bqResponse(bqRows()));
  assert.equal((await second).ok, true);
  assert.equal(admitted, 1);
});

test("without an accepted model set, or with the flag off, nothing is queried", async () => {
  for (const options of [{ config: { ...modelAcceptanceConfig, status: "blocked" } }, { env: { ...ENV, USTAAD_ENABLE_RISK_PREDICTION: "false" } }]) {
    const context = setup(options);
    const jobId = await planned(context);
    const { status, body } = await context.get("first", `?jobId=${jobId}`);
    assert.equal(status, 503);
    assert.equal(body.error.code, "SERVICE_UNAVAILABLE");
    assert.equal(context.requests.length, 0);
  }
});

test("unconfirmed model versions block attribution before the job or the query is read", async () => {
  const context = setup({ env: { ...ENV, USTAAD_ENFORCE_MODEL_VERSIONS: "true" } });
  try {
    const jobId = await planned(context);
    const { status, body } = await context.get("first", `?jobId=${jobId}`);
    assert.equal(status, 503);
    assert.match(body.error.code, /^MODEL_VERSION_/);
    assert.equal(context.reads.length, 0);
    assert.equal(context.requests.some((request) => request.body?.query), false);
  } finally {
    context.servicePorts.modelVersions.stop();
  }
});

test("the cache is bounded and drops the oldest job", async () => {
  let queries = 0;
  const explain = createRiskAttributionService({ cacheLimit: 2, modelAcceptance: modelAcceptanceConfig,
    bigquery: { query: async () => { queries += 1; return bqResponse(bqRows()); } } });
  const { order, conditions, recommended } = sheet("unused");
  const { orderId, sourcePoNumber, ...rest } = order;
  const loadPlan = async () => ({ ok: true, plan: { order: { ...rest, orderId }, conditions, ...recommended } });
  for (const jobId of ["a", "b", "c", "c", "b"]) assert.equal((await explain({ jobId, loadPlan })).ok, true);
  assert.equal(queries, 3);
  await explain({ jobId: "a", loadPlan });
  assert.equal(queries, 4);
});

test("the server mounts the route behind its session check", async () => {
  const server = await startIndexServer({
    PATH: process.env.PATH, USTAAD_AUTHORIZATION_MODE: "HACKATHON_DEMO", USTAAD_DEMO_SESSION_SIGNING_KEY: "a".repeat(64),
    USTAAD_ENABLE_APPROVAL_AUDIT: "true", USTAAD_SYNTHETIC_ONLY: "true",
  });
  try {
    const url = `http://127.0.0.1:${server.port}/insights/attribution?jobId=JOB-TEST-42`;
    assert.equal((await fetch(url)).status, 401);
  } finally {
    const exited = once(server.child, "exit");
    server.child.kill("SIGTERM");
    await exited;
  }
});
