// Planned lots by run date (ARC-FIN-INS-12): the account's own job sheets, one per lot, summed per date.
import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { authorizeSupervisor } from "../src/commands/authorize.js";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { createPlannedLotsService, PLANNED_LOT_ROW_LIMIT } from "../src/google-cloud/planned-lots-service.js";
import { createAccountQueryLimit } from "../src/account-query-limit.js";
import { registerInsightsRoutes } from "../src/insights-routes.js";
import { RunDatesResponseSchema } from "../src/insights/contracts.js";
import { RUN_DATE_LIMIT, runDates } from "../src/insights/run-dates.js";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { createUserSessionAuth, SESSION_COOKIE } from "../src/user-session-auth.js";
import { planFields } from "./fixtures/account-plan.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";

const projectId = "prepagent-hack";
const NOW = Date.UTC(2026, 11, 4, 6, 0, 0);
const COLUMNS = ["job_id", "run_date", "quantity", "entered_scrap_kg", "momentum_scrap_kg", "savings_kg", "savings_cost", "currency"];
const userSessionAuth = createUserSessionAuth({
  projectId,
  auth: {
    verifyIdToken: async () => { throw new Error("not used"); },
    createSessionCookie: async () => { throw new Error("not used"); },
    verifySessionCookie: async (uid) => ({
      uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId, email: `${uid}@gmail.com`, email_verified: true,
      firebase: { sign_in_provider: "google.com" },
    }),
  },
});
const sessionOf = async (uid) => (await userSessionAuth.authenticate(uid)).principal.sessionId;

/** A BigQuery result as the REST API returns it, every value a string. */
const response = (rows, fields = COLUMNS) => ({
  jobComplete: true, schema: { fields: fields.map((name) => ({ name })) },
  rows: rows.map((row) => ({ f: row.map((v) => ({ v: v === null ? null : String(v) })) })),
});
const asCells = (sheet) => [sheet.jobId, sheet.runDate, sheet.quantity, sheet.entered, sheet.momentum, sheet.savingsKg, sheet.savingsCost, sheet.currency];

/**
 * Job sheets in a table that answers as planned_lots.sql does: the rows whose job ID starts with
 * the prefix it is given. The lot store holds each sheet's revision.
 */
function setup() {
  const firestore = fakeFirestore();
  const clock = { now: NOW - 3_600_000 };
  const store = createFirestoreLotStore({ projectId, fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token", now: () => clock.now });
  const table = [];
  const queries = [];
  const bigquery = { query: async ({ sql, parameters }) => {
    queries.push({ sql, parameters });
    return response(table.filter((sheet) => sheet.jobId.startsWith(parameters.job_prefix)).map(asCells));
  } };
  const servicePorts = { availability: { queryPlannedLots: true }, queryPlannedLots: createPlannedLotsService({ bigquery }) };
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
    commandResponse: (c, { status, ...body }) => c.json(body, body.ok ? 200 : status),
    commandContext: (c) => ({
      principal: c.get("principal"), signal: c.req.raw.signal, lotRevisions: { enabled: true, store },
      modelAcceptanceConfig, servicePorts: context.servicePorts, accountQueryLimit: context.accountQueryLimit,
      now: () => NOW, log: () => {},
    }),
  });
  const request = async (uid, query = "") => {
    const response = await app.request(`http://localhost/insights/run-dates${query}`, { headers: uid ? { Cookie: `${SESSION_COOKIE}=${uid}` } : {} });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() };
  };
  const runDatesOf = async (uid) => {
    const { status, cache, body } = await request(uid);
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(cache, "private, no-store");
    return RunDatesResponseSchema.parse(body).runDates;
  };
  /** Plans lot `lot` again as job `n`, storing its job sheet; the store makes it current and retires the one before. */
  async function plan(uid, n, sheet, { lot = n } = {}) {
    const sessionId = await sessionOf(uid);
    const lotId = `LOT-USER-${sessionId}-${String(lot).padStart(12, "0")}`;
    const jobId = `JOB-USER-${sessionId}-${String(n).padStart(40, "0")}`;
    clock.now += 60_000;
    await store.registerPending({ lotId, ownerSessionId: sessionId, jobId, requestFingerprint: "e".repeat(64), conditions: [] });
    await store.makeCurrent({ lotId, jobId, revisionFingerprint: "c".repeat(64), plan: planFields() });
    table.push({ jobId, currency: "INR", ...sheet });
    return { jobId, lotId };
  }
  const context = { store, table, queries, servicePorts, accountQueryLimit: undefined, request, runDatesOf, plan };
  return context;
}

const sheet = (runDate, quantity, entered, momentum, savingsKg, savingsCost) => ({ runDate, quantity, entered, momentum, savingsKg, savingsCost });

test("each run date shows its lots, boxes, predicted scrap for both setups and the stored saving, newest first", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 5.25, 5, 0.25, 11));
  await context.plan("first", 2, sheet("2026-11-20", 3000, 11.5, 9.625, 1.875, 98));
  await context.plan("first", 3, sheet("2026-11-12", 500, 2.5, 2.5, 0, 0));
  await context.plan("first", 4, sheet("2026-11-20", 200, 1, 0.75, 0.25, 12));
  await context.plan("first", 5, sheet("2026-11-12", 74, 0.75, 0.5, 0.25, 9));
  assert.deepEqual(await context.runDatesOf("first"), { status: "ready", data: { days: [
    { runDate: "2026-11-20", lots: 2, boxes: 3200, enteredScrapKg: 12.5, momentumScrapKg: 10.375, savings: { kg: 2.125, amount: 110, currency: "INR" } },
    { runDate: "2026-11-12", lots: 3, boxes: 1574, enteredScrapKg: 8.5, momentumScrapKg: 8, savings: { kg: 0.5, amount: 20, currency: "INR" } },
  ] } });
});

test("a replaced draft is not counted: only the lot's current revision is", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  await context.plan("first", 2, sheet("2026-11-12", 1000, 7, 6, 1, 40), { lot: 1 });
  await context.plan("first", 3, sheet("2026-11-20", 400, 3, 2, 1, 30));
  assert.deepEqual((await context.runDatesOf("first")).data.days.map((day) => [day.runDate, day.lots, day.enteredScrapKg, day.savings.amount]),
    [["2026-11-20", 1, 3, 30], ["2026-11-12", 1, 7, 40]]);
});

test("an approved revision counts, but a newer draft of the same lot takes its place", async () => {
  const context = setup();
  const approved = await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  await context.store.beginApproval({ jobId: approved.jobId, revisionFingerprint: "c".repeat(64) });
  await context.store.finishApproval({ jobId: approved.jobId, approved: true });
  assert.deepEqual((await context.runDatesOf("first")).data.days.map((day) => [day.runDate, day.lots, day.enteredScrapKg]), [["2026-11-12", 1, 9]]);
  await context.plan("first", 2, sheet("2026-11-13", 1000, 7, 6, 1, 40), { lot: 1 });
  assert.deepEqual((await context.runDatesOf("first")).data.days.map((day) => [day.runDate, day.lots, day.enteredScrapKg]), [["2026-11-13", 1, 7]]);
});

test("a job sheet whose revision is missing or still pending is not counted", async () => {
  const context = setup();
  const kept = await context.plan("first", 1, sheet("2026-11-12", 100, 1, 1, 0, 0));
  const sessionId = await sessionOf("first");
  context.table.push({ jobId: `JOB-USER-${sessionId}-${"9".repeat(40)}`, currency: "INR", ...sheet("2026-11-12", 900, 9, 9, 0, 0) });
  const pending = `JOB-USER-${sessionId}-${"8".repeat(40)}`;
  await context.store.registerPending({ lotId: `LOT-USER-${sessionId}-${"8".repeat(12)}`, ownerSessionId: sessionId, jobId: pending,
    requestFingerprint: "e".repeat(64), conditions: [] });
  context.table.push({ jobId: pending, currency: "INR", ...sheet("2026-11-12", 800, 8, 8, 0, 0) });
  const days = (await context.runDatesOf("first")).data.days;
  assert.deepEqual(days.map((day) => [day.lots, day.boxes]), [[1, 100]], kept.jobId);
});

test("each account sees only its own lots, and the query asks for that account's job IDs only", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  await context.plan("second", 2, sheet("2026-11-12", 700, 4, 3, 1, 25));
  await context.plan("second", 3, sheet("2026-11-20", 300, 2, 1, 1, 20));
  const first = await context.runDatesOf("first");
  const second = await context.runDatesOf("second");
  assert.deepEqual(first.data.days.map((day) => [day.runDate, day.lots, day.boxes]), [["2026-11-12", 1, 1000]]);
  assert.deepEqual(second.data.days.map((day) => [day.runDate, day.lots, day.boxes]), [["2026-11-20", 1, 300], ["2026-11-12", 1, 700]]);
  assert.deepEqual(context.queries.map(({ parameters }) => parameters),
    [{ job_prefix: `JOB-USER-${await sessionOf("first")}-` }, { job_prefix: `JOB-USER-${await sessionOf("second")}-` }]);
  assert.match(context.queries[0].sql, /WHERE STARTS_WITH\(job_id, @job_prefix\)/);
  assert.deepEqual(await context.runDatesOf("third"), { status: "empty", reason: "no_plan" });
});

test("rows from another account are dropped even when the source returns them", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  await context.plan("second", 2, sheet("2026-11-12", 700, 4, 3, 1, 25));
  const everyRow = context.table.map((row) => ({
    jobId: row.jobId, runDate: row.runDate, quantity: row.quantity, enteredScrapKg: row.entered, momentumScrapKg: row.momentum,
    savingsKg: row.savingsKg, savingsCost: row.savingsCost, currency: row.currency,
  }));
  context.servicePorts.queryPlannedLots = async () => ({ ok: true, rows: everyRow });
  assert.deepEqual((await context.runDatesOf("second")).data.days.map((day) => [day.lots, day.boxes]), [[1, 700]]);
});

test("a source that is not configured or fails shows no figure", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  context.servicePorts.availability.queryPlannedLots = false;
  assert.deepEqual(await context.runDatesOf("first"), { status: "unavailable", reason: "not_configured" });
  context.servicePorts.availability.queryPlannedLots = true;
  context.servicePorts.queryPlannedLots = async () => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE" } });
  assert.deepEqual(await context.runDatesOf("first"), { status: "unavailable", reason: "source_failed" });
});

test("no session is 401 and no query parameter can name an account", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  const refused = await context.request(undefined);
  assert.equal(refused.status, 401);
  assert.equal(refused.body.runDates, undefined);
  const named = await context.request("second", `?ownerSessionId=${await sessionOf("first")}`);
  assert.equal(named.status, 400);
  assert.equal(named.body.error.code, "VALIDATION_ERROR");
  assert.equal(named.body.runDates, undefined);
  assert.equal(context.queries.length, 0);
});

test("a new query counts against the account's data requests, and a refused one runs nothing", async () => {
  const context = setup();
  await context.plan("first", 1, sheet("2026-11-12", 1000, 9, 8, 1, 50));
  context.accountQueryLimit = createAccountQueryLimit({ limits: { perHour: 1, perDay: 5 }, now: () => NOW });
  assert.equal((await context.runDatesOf("first")).status, "ready");
  assert.deepEqual(await context.runDatesOf("first"), { status: "unavailable", reason: "source_failed" });
  assert.equal(context.queries.length, 1);
});

test("the service refuses a prefix that names no account and a result it cannot trust", async () => {
  const sessionId = "a".repeat(32);
  const prefix = `JOB-USER-${sessionId}-`;
  const row = [`${prefix}${"1".repeat(40)}`, "2026-11-12", 100, 1.5, 1.25, 0.25, 12, "INR"];
  const service = (result) => createPlannedLotsService({ bigquery: { query: async () => result } });
  for (const jobPrefix of [undefined, "JOB-USER-", "JOB-USER-%", `JOB-USER-${sessionId}`, `JOB-OTHER-${sessionId}-`]) {
    await assert.rejects(service(response([row]))({ jobPrefix }), TypeError, String(jobPrefix));
  }
  assert.deepEqual(await service(response([row]))({ jobPrefix: prefix }), { ok: true, rows: [{
    jobId: row[0], runDate: "2026-11-12", quantity: 100, enteredScrapKg: 1.5, momentumScrapKg: 1.25, savingsKg: 0.25, savingsCost: 12, currency: "INR",
  }] });
  for (const [name, result, code] of [
    ["another account's row", response([[`JOB-USER-${"b".repeat(32)}-${"1".repeat(40)}`, ...row.slice(1)]]), "PLANNED_LOTS_ROW_INVALID"],
    ["a missing figure", response([[...row.slice(0, 3), null, ...row.slice(4)]]), "PLANNED_LOTS_ROW_INVALID"],
    ["a missing run date", response([[row[0], null, ...row.slice(2)]]), "PLANNED_LOTS_ROW_INVALID"],
    ["negative scrap", response([[...row.slice(0, 3), -1, ...row.slice(4)]]), "PLANNED_LOTS_ROW_INVALID"],
    ["renamed columns", response([row], COLUMNS.toReversed()), "PLANNED_LOTS_SCHEMA_MISMATCH"],
    ["too many rows", response(Array.from({ length: PLANNED_LOT_ROW_LIMIT + 1 }, () => row)), "PLANNED_LOTS_TOO_MANY"],
  ]) {
    await assert.rejects(service(result)({ jobPrefix: prefix }), { code }, name);
  }
});

test("the port is built with job storage and sends one bounded, parameterised query", async () => {
  const requests = [];
  const ports = (env) => createConfiguredServicePorts({
    env: { PROJECT_ID: projectId, BUCKET: "prepagent-hack-data", ...env },
    tokenProvider: async () => "token",
    fetchImpl: async (url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json(response([]));
    },
  });
  assert.equal(ports({}).availability.queryPlannedLots, false);
  const configured = ports({ USTAAD_ENABLE_JOB_STORAGE: "true", USTAAD_ENABLE_BIGQUERY_WRITES: "true" });
  assert.equal(configured.availability.queryPlannedLots, true);
  const prefix = `JOB-USER-${"c".repeat(32)}-`;
  assert.deepEqual(await configured.queryPlannedLots({ jobPrefix: prefix }), { ok: true, rows: [] });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].maximumBytesBilled, String(50 * 1024 * 1024));
  assert.equal(requests[0].useLegacySql, false);
  assert.deepEqual(requests[0].queryParameters, [{ name: "job_prefix", parameterType: { type: "STRING" }, parameterValue: { value: prefix } }]);
  assert.match(requests[0].query, /FROM prepagent\.job_sheets\s+WHERE STARTS_WITH\(job_id, @job_prefix\)/);
});

test("dates are grouped and capped at the newest 62, and mixed currencies give no amount", () => {
  const row = (runDate, currency = "INR") => ({ jobId: `J-${runDate}-${currency}`, runDate, quantity: 10, enteredScrapKg: 2, momentumScrapKg: 1,
    savingsKg: 1, savingsCost: 5, currency });
  const dates = Array.from({ length: RUN_DATE_LIMIT + 3 }, (_, index) => new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10));
  const days = runDates(dates.map((date) => row(date)).toReversed());
  assert.equal(days.length, RUN_DATE_LIMIT);
  assert.deepEqual([days[0].runDate, days.at(-1).runDate], [dates.at(-1), dates[3]]);
  assert.deepEqual(runDates([row("2026-11-12"), row("2026-11-12", "USD"), row("2026-11-12")]),
    [{ runDate: "2026-11-12", lots: 3, boxes: 30, enteredScrapKg: 6, momentumScrapKg: 3, savings: { kg: 3, amount: null, currency: null } }]);
});
