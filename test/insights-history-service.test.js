// Monthly modeled history (INS-05): counts from the query, shares worked out in code.
import assert from "node:assert/strict";
import test from "node:test";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { createInsightsHistoryService, HISTORY_CACHE_MS } from "../src/google-cloud/insights-history-service.js";
import { buildInsightsSnapshot } from "../src/insights/snapshot.js";
import { InsightsPageResponseSchema } from "../src/insights/contracts.js";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { READ_FAILURE_CACHE_MS } from "../src/shared-read.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";

const response = (rows, fields = ["month", "primary_defect", "lots", "boxes"]) => ({
  jobComplete: true, schema: { fields: fields.map((name) => ({ name })) },
  rows: rows.map((row) => ({ f: row.map((v) => ({ v: v === null ? null : String(v) })) })),
});
const ROWS = [["2026-05", "WARP", 3, 900], ["2026-05", "PRINT", 1, 100], ["2026-09", "CRACK", 2, 50]];

const principal = (await createUserSessionAuth({ projectId: "prepagent-hack", auth: {
  verifyIdToken: async () => assert.fail("Expected a session cookie."),
  createSessionCookie: async () => assert.fail("Expected an existing session."),
  verifySessionCookie: async (uid) => ({
    uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: "prepagent-hack", email: "judge@university.edu.sg",
    email_verified: true, firebase: { sign_in_provider: "google.com" },
  }),
} }).authenticate("judge")).principal;

function ports(results, env = { USTAAD_ENABLE_INSIGHTS_HISTORY: "true" }) {
  const requests = [];
  const servicePorts = createConfiguredServicePorts({
    env: { PROJECT_ID: "prepagent-hack", USTAAD_AUTH_MODE: "FIREBASE_SESSION", ...env },
    tokenProvider: async () => "token",
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(init.body) });
      const next = results.length > 1 ? results.shift() : results[0];
      return Response.json(next.body ?? next, { status: next.status ?? 200 });
    },
  });
  const history = async () => {
    const result = await buildInsightsSnapshot({ principal }, {
      lotRevisions: { enabled: true, store: { getAccountPlans: async () => [] } },
      modelAcceptanceConfig, servicePorts, log: () => {},
    });
    return InsightsPageResponseSchema.parse(result).sections.history;
  };
  return { requests, history };
}

test("a Google account gets all seven months, with shares from the counts and no zero rate for an empty month", async () => {
  const context = ports([response(ROWS)]);
  const section = await context.history();
  assert.equal(section.status, "ready", JSON.stringify(section));
  assert.equal(section.data.basis, "modeled");
  assert.deepEqual(section.data.months.map((m) => [m.month, m.lots, m.boxes]), [
    ["2026-05", 4, 1000], ["2026-06", 0, 0], ["2026-07", 0, 0], ["2026-08", 0, 0],
    ["2026-09", 2, 50], ["2026-10", 0, 0], ["2026-11", 0, 0],
  ]);
  const [may, june] = section.data.months;
  assert.deepEqual(may.mainDefect.WARP, { lots: 3, sharePct: 75 });
  assert.deepEqual(may.mainDefect.PRINT, { lots: 1, sharePct: 25 });
  assert.deepEqual(may.mainDefect.DELAM, { lots: 0, sharePct: 0 });
  for (const defect of Object.values(june.mainDefect)) assert.deepEqual(defect, { lots: 0, sharePct: null });
});

test("one bounded query over the fixed range serves later reads from the cache", async () => {
  const context = ports([response(ROWS)]);
  const first = await context.history();
  assert.deepEqual(await context.history(), first);
  assert.equal(context.requests.length, 1);
  const [{ url, body }] = context.requests;
  assert.match(url, /^https:\/\/bigquery\.googleapis\.com\//);
  assert.equal(body.maximumBytesBilled, String(50 * 1024 * 1024));
  assert.match(body.query, /FROM prepagent\.lots\s+WHERE run_date BETWEEN DATE '2026-05-01' AND DATE '2026-11-30'/);
  assert.match(body.query, /COUNT\(\*\) AS lots,\s+SUM\(quantity\) AS boxes/);
});

test("the cache expires", async () => {
  let queries = 0;
  let clock = 0;
  const query = createInsightsHistoryService({ now: () => clock,
    bigquery: { query: async () => { queries += 1; return response(ROWS); } } });
  await query();
  clock = HISTORY_CACHE_MS - 1;
  await query();
  assert.equal(queries, 1);
  clock = HISTORY_CACHE_MS;
  await query();
  assert.equal(queries, 2);
});

test("no rows is empty, not seven months of zero", async () => {
  assert.deepEqual(await ports([response([])]).history(), { status: "empty", reason: "no_history" });
});

test("a failed or malformed result is unavailable and is not queried again for a short time", async (t) => {
  let clock = 0;
  t.mock.method(Date, "now", () => clock);
  const broken = [
    { status: 500, body: { error: { message: "no" } } },
    response(ROWS, ["month", "defect", "lots", "boxes"]),
    response([["2026-12", "WARP", 1, 1]]),
    response([["2026-05", null, 1, 1]]),
    response([["2026-05", "WARP", 0, 1]]),
    response([["2026-05", "WARP", 1, null]]),
    response([ROWS[0], ROWS[0]]),
  ];
  for (const result of broken) {
    const context = ports([result, response(ROWS)]);
    const unavailable = { status: "unavailable", reason: "source_failed" };
    assert.deepEqual(await context.history(), unavailable, JSON.stringify(result));
    clock += READ_FAILURE_CACHE_MS - 1;
    assert.deepEqual(await context.history(), unavailable);
    assert.equal(context.requests.length, 1);
    clock += 1;
    assert.equal((await context.history()).status, "ready");
    assert.equal(context.requests.length, 2);
  }
});

test("readers share one query in flight, and one leaving does not fail the others", async () => {
  const queries = [];
  const query = createInsightsHistoryService({ bigquery: { query: ({ signal }) => new Promise((resolve, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    queries.push(resolve);
  }) } });
  const leaving = new AbortController();
  const first = query({ signal: leaving.signal });
  const second = query();
  leaving.abort(new Error("left"));
  await assert.rejects(first, /left/);
  assert.equal(queries.length, 1);
  queries[0](response(ROWS));
  assert.equal((await second).ok, true);
  assert.equal((await query()).ok, true);
  assert.equal(queries.length, 1);
});

test("with the flag off the section is not configured and nothing is queried", async () => {
  const context = ports([response(ROWS)], {});
  assert.deepEqual(await context.history(), { status: "unavailable", reason: "not_configured" });
  assert.equal(context.requests.length, 0);
});
