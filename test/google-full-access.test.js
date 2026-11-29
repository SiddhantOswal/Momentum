import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";
import { lotBackend } from "./fixtures/arc-lot-flow.js";
import { startIndexServer, stopAllStarted } from "./helpers/server.js";

const PROJECT_ID = "prepagent-hack";
const modelConfig = { modelCallsEnabled: true, testModel: "test", location: "asia-south1" };
const BASE_ENV = {
  PROJECT_ID, BUCKET: "prepagent-hack-data", USTAAD_SYNTHETIC_ONLY: "true", USTAAD_ENABLE_LIVE_MODEL_CALLS: "true",
  USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
  GEMINI_BUDGET_LIMITS: JSON.stringify({
    pool: "live", dayLimit: 300, sessionDayLimit: 40, ipDayLimit: 120, minuteLimit: 20, sessionMinuteLimit: 6,
  }),
};
const OPTIMIZER = { USTAAD_OPTIMIZER_CONTRACT_STATUS: "approved", USTAAD_OPTIMIZER_CONTRACT_VERSION: "test-1" };
// Each switch and the ports it turns on, whatever the sign-in mode.
const SWITCHES = [
  [{ USTAAD_ENABLE_ARC_METRICS: "true" }, ["queryMetric"]],
  [{ USTAAD_ENABLE_IMPACT_SUMMARY: "true" }, ["getImpactSummary"]],
  [{ USTAAD_PLANT_ID: "PLANT-01" }, ["currentConditions"]],
  [{ USTAAD_ENABLE_RISK_PREDICTION: "true", ...OPTIMIZER }, ["predictRisk", "optimizeRisk", "explainRisk"]],
  [{ USTAAD_ENABLE_HISTORICAL_EVIDENCE: "true" }, ["findSimilarRuns", "findSeenBefore"]],
  [{ USTAAD_ENABLE_DEFECT_DIAGNOSIS: "true" }, ["diagnoseDefectPhoto"]],
  [{ USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION: "true" }, ["getApprovedPhotos", "classifyApprovedPhoto"]],
  [{ USTAAD_ENABLE_JOB_STORAGE: "true", USTAAD_ENABLE_BIGQUERY_WRITES: "true", USTAAD_ENABLE_APPROVAL_AUDIT: "true" },
    ["createDraftJobSheet", "getStoredJobSheet", "approveJob", "getJobCard"]],
  [{ USTAAD_ENABLE_BIGQUERY_WRITES: "true", USTAAD_ENABLE_FEEDBACK_WRITES: "true" }, ["saveFeedback"]],
];
const ALL_ON = Object.assign({}, ...SWITCHES.map(([env]) => env));
// Available from the project, bucket and live model settings alone.
const ALWAYS = ["extractOrder", "getLotOrder"];
// No adapter is built for these in any sign-in mode; job creation is reported separately by /api/status.
const NEVER = ["getInsights", "prepareJob"];

async function account(uid) {
  const auth = createUserSessionAuth({ projectId: PROJECT_ID, auth: {
    verifyIdToken: async () => assert.fail("Expected a session cookie."),
    createSessionCookie: async () => assert.fail("Expected an existing session."),
    verifySessionCookie: async () => ({
      uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: PROJECT_ID, email: `${uid}@university.edu.sg`,
      email_verified: true, firebase: { sign_in_provider: "google.com" },
    }),
  } });
  return (await auth.authenticate(uid)).principal;
}

const ports = (env) => createConfiguredServicePorts({
  env: { ...BASE_ENV, ...env }, modelConfig,
  fetchImpl: () => assert.fail("Configuration must not call a cloud service."),
});
const google = (env) => ports({ ...env, USTAAD_AUTH_MODE: "FIREBASE_SESSION" });
const on = ({ availability }) => Object.keys(availability).filter((name) => availability[name]).sort();

test("with every switch on, a Google deployment has every port that has an adapter", () => {
  const account = google(ALL_ON);
  assert.deepEqual(on(account), Object.keys(account.availability).filter((name) => !NEVER.includes(name)).sort());
  assert.equal(account.planSimilarRuns, undefined);
});

test("with every switch off, only the ports that have no switch are available", () => {
  assert.deepEqual(on(google({})), ALWAYS.toSorted());
});

for (const [env, names] of SWITCHES) {
  test(`${Object.keys(env)[0]} turns ${names.join(", ")} on and off in both sign-in modes`, () => {
    const without = { ...ALL_ON };
    // The BigQuery write switch is shared by job storage and feedback; drop only this row's own switch.
    delete without[Object.keys(env).find((key) => key !== "USTAAD_ENABLE_BIGQUERY_WRITES")];
    for (const build of [google, ports]) {
      for (const name of names) {
        assert.equal(build(ALL_ON).availability[name], true, `${name} on`);
        // Approval is the one job port that follows the audit switch rather than storage.
        if (name === "createDraftJobSheet" || name === "getStoredJobSheet" || name === "getJobCard") {
          assert.equal(build({ ...ALL_ON, USTAAD_ENABLE_JOB_STORAGE: "false" }).availability[name], false, `${name} off`);
        } else {
          assert.equal(build(without).availability[name], false, `${name} off`);
        }
      }
    }
  });
}

test("with history off a Google plan carries no past lots, and history stays unavailable", async () => {
  const account = google({ ...ALL_ON, USTAAD_ENABLE_HISTORICAL_EVIDENCE: "false" });
  assert.deepEqual(await account.planSimilarRuns({}), { ok: true, evidence: [] });
  assert.equal((await account.findSimilarRuns({})).error.code, "SERVICE_UNAVAILABLE");
  assert.equal(ports({ USTAAD_ENABLE_RISK_PREDICTION: "true" }).planSimilarRuns, undefined);
});

test("the coordinator plans with the history-off stand-in instead of the unavailable port", async () => {
  const backend = lotBackend({ planServices: {
    findSimilarRuns: async () => assert.fail("The unavailable port must not be used."),
    planSimilarRuns: async () => ({ ok: true, evidence: [] }),
  } });
  const principal = await account("planner");
  const review = await backend.dashboard.readOrder(principal);
  const planned = await backend.dashboard.planLot(principal, {
    review, lotId: `LOT-USER-${principal.sessionId}-${"1".repeat(12)}`, idempotencyKey: "history-off-plan",
  });
  assert.equal(planned.ok, true, JSON.stringify(planned.error));
  assert.deepEqual(planned.jobSheet.evidence, []);
});

const ORIGIN = "https://momentum.example";
const sessionIdFor = (uid) => createHash("sha256").update(JSON.stringify([PROJECT_ID, uid])).digest("hex").slice(0, 32);
const jobFor = (uid) => `JOB-USER-${sessionIdFor(uid)}-${"a".repeat(40)}`;

async function googleServer(t) {
  t.after(stopAllStarted);
  const { port } = await startIndexServer({
    PATH: process.env.PATH, K_SERVICE: "momentum", PROJECT_ID, USTAAD_AUTH_MODE: "FIREBASE_SESSION",
    USTAAD_PUBLIC_ORIGIN: ORIGIN, USTAAD_SYNTHETIC_ONLY: "true",
  }, { entry: "test/fixtures/google-server.mjs" });
  return (path, { uid, method = "GET", json, body } = {}) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, redirect: "manual",
    headers: {
      Origin: ORIGIN, ...(uid ? { Cookie: `__Host-momentum-session=${uid}` } : {}),
      ...(json ? { "Content-Type": "application/json" } : {}),
    },
    body: json ? JSON.stringify(json) : body,
  });
}

const order = {
  orderId: "TEST-PO-1", itemCode: "PKBX0041", customerId: "CUSTOMER-1", boxStyle: "RSC", lengthMm: 520, widthMm: 360,
  heightMm: 260, ply: 3, fluteProfile: "B", topLinerGsm: 125, fluteGsm: 115, innerLinerGsm: 125, linerBf: 18,
  paperType: "VIRGIN", paperSupplier: "SUPPLIER-1", inkColors: 2, inkCoveragePct: 40, quantity: 100,
};
const conditions = { runDate: "2026-11-30", shift: "DAY", ambientRhPct: 60, ambientTempC: 28, paperMoisturePct: 8 };
const photoForm = (lotId) => {
  const form = new FormData();
  form.append("file", new File([new Uint8Array([0xff, 0xd8, 0xff])], "sheet.jpg", { type: "image/jpeg" }));
  if (lotId) form.append("lotId", lotId);
  return form;
};
const openRoutes = (uid) => [
  ["/api/auth/me"],
  ["/conditions/current?shift=DAY"],
  ["/impact/summary"],
  ["/evidence/approved-photos"],
  ["/evidence/classify-photo", { method: "POST", json: { photoId: "photo-01" } }],
  ["/evidence/diagnose-photo", { method: "POST", body: photoForm() }],
  ["/evidence/seen-before", { method: "POST", json: { defect: "WARP", ambientRhPct: 60 } }],
  ["/risk/similar-runs", { method: "POST", json: { order, conditions } }],
  [`/jobs/${jobFor(uid)}`],
  [`/jobs/${jobFor(uid)}/feedback`, { method: "POST", json: { jobId: jobFor(uid), rateWarpPct: 2 } }],
  ["/api/lots"],
];

test("a verified account on another domain signs in and reaches every data route", async (t) => {
  const request = await googleServer(t);
  const session = await request("/api/auth/session", { method: "POST", json: { idToken: "judge.b.c" } });
  assert.equal(session.status, 200);
  assert.equal((await session.json()).user.email, "judge@university.edu.sg");
  for (const [path, options] of openRoutes("judge")) {
    const response = await request(path, { uid: "judge", ...options });
    assert.equal(response.status, 200, `${path} ${await response.clone().text()}`);
  }
});

test("signed out, every data route including the impact summary answers 401", async (t) => {
  const request = await googleServer(t);
  for (const [path, options] of openRoutes("judge").slice(1)) {
    assert.equal((await request(path, options)).status, 401, path);
  }
});

test("a Google account still cannot attach feedback to a lot", async (t) => {
  // Operator notes joined on lot_id are shown to every account by similar_runs.sql and seen_before.sql.
  const request = await googleServer(t);
  const jobId = jobFor("judge");
  for (const lotId of ["LOT-SYNTHETIC-001", `LOT-USER-${sessionIdFor("judge")}-${"1".repeat(12)}`]) {
    const response = await request(`/jobs/${jobId}/feedback`, {
      uid: "judge", method: "POST", json: { jobId, lotId, rateWarpPct: 2, operatorNote: "shared text" },
    });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error.message, "The referenced lot was not found.");
  }
});

test("a file outside the sample allowlist is refused before extraction", async (t) => {
  const request = await googleServer(t);
  for (const path of ["/orders/extract", "/jobs"]) {
    const form = new FormData();
    form.append("file", new File([Buffer.from("%PDF-1.7\nA real customer order\n%%EOF")], "order.pdf", { type: "application/pdf" }));
    const response = await request(path, { uid: "judge", method: "POST", body: form });
    assert.equal(response.status, 400, path);
    assert.equal((await response.json()).error.message, "Only the approved sample orders can be read.", path);
  }
});
