import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createToolRegistry } from "../src/arc/tools/index.js";
import { approveJob } from "../src/commands/approve-job.js";
import { getLot } from "../src/commands/get-lot.js";
import { diagnoseUploadedPhoto } from "../src/commands/photos.js";
import { updateLotConditions } from "../src/commands/update-conditions.js";
import { createCurrentConditionsService } from "../src/google-cloud/current-conditions-service.js";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { createUserSessionAuth, SESSION_COOKIE } from "../src/user-session-auth.js";
import { lotBackend } from "./fixtures/arc-lot-flow.js";
import { action, events, fixture } from "./fixtures/arc-turn-runner.js";
import { startIndexServer, stopAllStarted } from "./helpers/server.js";

const PROJECT_ID = "prepagent-hack";
const modelConfig = { modelCallsEnabled: true, testModel: "test", location: "asia-south1" };
const BASE_ENV = {
  PROJECT_ID, BUCKET: "prepagent-hack-data", USTAAD_SYNTHETIC_ONLY: "true", USTAAD_ENABLE_LIVE_MODEL_CALLS: "true",
  USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
  GEMINI_BUDGET_LIMITS: JSON.stringify({
    pool: "live", dayLimit: 300, sessionDayLimit: 40, ipDayLimit: 120, minuteLimit: 20, sessionMinuteLimit: 6,
    photoUploads: { perSessionPerDay: 5 },
  }),
};
const OPTIMIZER = { USTAAD_OPTIMIZER_CONTRACT_STATUS: "approved", USTAAD_OPTIMIZER_CONTRACT_VERSION: "test-1" };
// Each switch and the ports it turns on, whatever the sign-in mode.
const SWITCHES = [
  [{ USTAAD_ENABLE_ARC_METRICS: "true" }, ["queryMetric"]],
  [{ USTAAD_ENABLE_IMPACT_SUMMARY: "true" }, ["getImpactSummary"]],
  [{ USTAAD_ENABLE_INSIGHTS_HISTORY: "true" }, ["queryMonthlyHistory"]],
  [{ USTAAD_PLANT_ID: "PLANT-01" }, ["currentConditions"]],
  [{ USTAAD_ENABLE_RISK_PREDICTION: "true", ...OPTIMIZER }, ["predictRisk", "optimizeRisk", "explainRisk", "explainAttribution"]],
  [{ USTAAD_ENABLE_HISTORICAL_EVIDENCE: "true" }, ["findSimilarRuns", "findSeenBefore"]],
  [{ USTAAD_ENABLE_DEFECT_DIAGNOSIS: "true" }, ["diagnoseDefectPhoto"]],
  [{ USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION: "true" }, ["getApprovedPhotos", "getApprovedPhotoImage", "classifyApprovedPhoto"]],
  [{ USTAAD_ENABLE_JOB_STORAGE: "true", USTAAD_ENABLE_BIGQUERY_WRITES: "true", USTAAD_ENABLE_APPROVAL_AUDIT: "true" },
    ["createDraftJobSheet", "getStoredJobSheet", "approveJob", "getJobCard", "queryPlannedLots"]],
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
  ["/conditions/weather"],
  ["/conditions/current?shift=DAY"],
  ["/impact/summary"],
  ["/evidence/approved-photos"],
  ["/evidence/approved-photos/photo-01/image"],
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

test("another account's lot answers like a lot that does not exist, on every lot command", async () => {
  const backend = lotBackend();
  const [owner, stranger] = [await account("owner"), await account("stranger")];
  const lotId = `LOT-USER-${owner.sessionId}-${"2".repeat(12)}`;
  const review = await backend.dashboard.readOrder(owner);
  const planned = await backend.dashboard.planLot(owner, { review, lotId, idempotencyKey: "owner-plan" });
  assert.equal(planned.ok, true);
  const submitted = backend.requests.submit.length;
  const deps = backend.dashboard.deps(stranger);
  const missing = await getLot({ lotId: `LOT-USER-${stranger.sessionId}-${"3".repeat(12)}` }, deps);
  const read = await getLot({ lotId }, deps);
  const write = await updateLotConditions({ lotId, body: { conditions: [{ field: "paperMoisturePct", value: 8, source: "typed" }] } }, deps);
  const plan = await backend.dashboard.planLot(stranger, {
    review: await backend.dashboard.readOrder(stranger), lotId, idempotencyKey: "stranger-plan",
  });
  assert.deepEqual([missing.status, missing.error.code], [404, "LOT_NOT_FOUND"]);
  for (const refused of [read, write, plan]) assert.deepEqual(refused, missing);
  assert.equal(backend.requests.submit.length, submitted);
});

test("a photo naming another account's lot or job is refused before diagnosis", async () => {
  const [owner, stranger] = [await account("owner"), await account("stranger")];
  const calls = [];
  const deps = (principal) => ({
    principal, liveStore: { publish: async () => {} },
    servicePorts: { diagnoseDefectPhoto: async () => { calls.push(principal.uid); return { ok: true, recognised: false }; } },
  });
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "sheet.jpg", { type: "image/jpeg" });
  const own = [`LOT-USER-${owner.sessionId}-${"4".repeat(12)}`, jobFor("owner")];
  for (const lotId of [...own, "LOT-SYNTHETIC-001", "not a lot"]) {
    const refused = await diagnoseUploadedPhoto({ fields: { file, lotId } }, deps(stranger));
    assert.deepEqual([refused.status, refused.error.code], [404, "NOT_FOUND"], lotId);
  }
  assert.deepEqual(calls, []);
  for (const lotId of [...own, undefined]) {
    assert.equal((await diagnoseUploadedPhoto({ fields: { file, lotId } }, deps(owner))).ok, true);
  }
});

test("another account's job, card, approval, lot and upload answer 404 over HTTP", async (t) => {
  const request = await googleServer(t);
  const jobId = jobFor("owner");
  const lotId = `LOT-USER-${sessionIdFor("owner")}-${"5".repeat(12)}`;
  const routes = [
    [`/jobs/${jobId}`],
    [`/jobs/${jobId}/card.pdf`],
    [`/jobs/${jobId}/approve`, { method: "POST", json: { reviewConfirmed: true, revisionFingerprint: "a".repeat(64) } }],
    [`/jobs/${jobId}/feedback`, { method: "POST", json: { jobId, rateWarpPct: 2 } }],
    [`/lots/${lotId}`],
    [`/lots/${lotId}/conditions`, { method: "PUT", json: { conditions: [{ field: "paperMoisturePct", value: 8, source: "typed" }] } }],
    ["/evidence/diagnose-photo", { method: "POST", body: photoForm(lotId) }],
  ];
  for (const [path, options] of routes) {
    const response = await request(path, { uid: "stranger", ...options });
    assert.equal(response.status, 404, `${path} ${await response.clone().text()}`);
  }
});

test("another account cannot reach an Arc turn, run, order review, job or card", async () => {
  const [owner, stranger] = [await account("owner"), await account("stranger")];
  const backend = lotBackend();
  const auth = { authenticate: async (cookie) => ({ ok: true, principal: cookie === "owner" ? owner : stranger }) };
  const arc = fixture({
    account: { principal: owner, cookie: `${SESSION_COOKIE}=owner` }, router: () => assert.fail("A button never calls the router."),
    services: backend.servicePorts, commandDeps: { ...backend.commandDeps, userSessionAuth: auth }, lotStore: backend.lotStore,
  });
  const clientTurnId = randomUUID();
  const frames = await events(await arc.post(action("read_sample_order", { sampleId: "PO1" }), { clientTurnId }));
  const reviewId = frames.find(({ type, tool }) => type === "step.succeeded" && tool === "read_order").resultRef.id;
  const taskRunId = frames.find(({ taskRunId }) => taskRunId).taskRunId;
  for (const path of [`/api/arc/turns/${clientTurnId}`, `/api/arc/runs/${taskRunId}`, `/api/arc/reviews/${reviewId}`]) {
    assert.equal((await arc.request(path, { method: "GET" })).status, 200, path);
    const foreign = await arc.request(path, { method: "GET", headers: { Cookie: `${SESSION_COOKIE}=stranger` } });
    assert.equal(foreign.status, 404, path);
  }
});

test("Arc has no tool that approves, for a Google account", async () => {
  const principal = await account("owner");
  const registry = createToolRegistry({ principal, session: { sessionId: principal.sessionId, jobIds: [], activeLotIds: [] } });
  assert.deepEqual(Object.keys(registry.tools).filter((name) => /approv/i.test(name) && !name.includes("approved_photo")), []);
  assert.equal((await registry.execute("approve_job", { jobId: jobFor("owner") })).ok, false);
});

test("no message about a stored reading calls it a sensor reading", async () => {
  const empty = createCurrentConditionsService({ plantId: "PLANT-01", bigquery: { query: async () => ({
    schema: { fields: ["reading_id", "ts", "plant_id", "ambient_rh_pct", "ambient_temp_c", "paper_moisture_pct"].map((name) => ({ name })) }, rows: [],
  }) } });
  const failing = createCurrentConditionsService({ plantId: "PLANT-01", bigquery: { query: async () => { throw new Error("offline"); } } });
  const messages = [
    (await empty({ shift: "DAY" })).error.message,
    (await failing({ shift: "DAY" })).error.message,
    (await createConfiguredServicePorts({ env: {} }).currentConditions({})).error.message,
  ];
  for (const message of messages) assert.doesNotMatch(message, /sensor/i);
  for (const file of ["src/commands/status.js", "src/job-sheet-pdf.js", "src/ui/workflow.js", "web/src/lib/conditions.ts"]) {
    assert.doesNotMatch(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
      /"[^"\n]*(?:stored sensor|sensor (?:reading|data)|simulated sensor)[^"\n]*"/i, file);
  }
});

test("photo upload stays off until a daily limit is set under budget-v2", () => {
  const { photoUploads: _unset, ...limits } = JSON.parse(BASE_ENV.GEMINI_BUDGET_LIMITS);
  for (const patch of [{ GEMINI_BUDGET_LIMITS: JSON.stringify(limits) }, { USTAAD_GEMINI_BUDGET_POLICY: "" }]) {
    assert.equal(google({ ...ALL_ON, ...patch }).availability.diagnoseDefectPhoto, false);
  }
});

test("the sign-in page offers any Google account", () => {
  for (const file of ["site/login.html", "public/site/login.html"]) {
    const page = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(page, /gmail\.com or google\.com/, file);
    assert.match(page, /Use your Google account\./, file);
  }
});

test("a Google approval needs the reviewed revision even where the guard setting is off", async () => {
  const principal = await account("owner");
  const result = await approveJob({ jobId: jobFor("owner"), lang: "en", currency: "INR", body: undefined }, {
    principal, userSessionAuth: {}, lotRevisions: { enabled: true, enforceGuard: false, store: lotBackend().lotStore },
    servicePorts: { approveJob: async () => assert.fail("Approval must not run without the review confirmation.") },
  });
  assert.deepEqual([result.ok, result.error.code], [false, "REVIEW_CONFIRMATION_REQUIRED"]);
});

test("a run trace is readable only by the account that made it", async (t) => {
  const request = await googleServer(t);
  const made = await request("/risk/similar-runs", { uid: "owner", method: "POST", json: { order, conditions } });
  const { runId } = await made.json();
  // The owner passes the ownership check and reaches the trace routes; the stranger is stopped before them.
  const read = async (uid) => (await (await request(`/api/runs/${runId}/events`, { uid })).json()).error.code;
  assert.equal(await read("owner"), "TRACE_NOT_FOUND");
  assert.equal(await read("stranger"), "NOT_FOUND");
});

test("one account's floor events never appear in another account's feed", async (t) => {
  const request = await googleServer(t);
  assert.equal((await request("/evidence/diagnose-photo", { uid: "owner", method: "POST", body: photoForm() })).status, 200);
  const feed = async (uid) => (await (await request("/api/lots", { uid })).json()).events.map((event) => event.type);
  assert.deepEqual(await feed("owner"), ["defect.logged"]);
  assert.deepEqual(await feed("stranger"), []);
});

test("a demo session cannot attach a photo event to another session's lot", async () => {
  const auth = createHackathonDemoAuthenticator({ mode: "HACKATHON_DEMO", signingKey: "d".repeat(64), syntheticOnly: true, auditEnabled: true });
  const principal = auth.authenticate(auth.issue(ORIGIN), ORIGIN).principal;
  const calls = [];
  const deps = { principal, liveStore: { publish: async () => {} },
    servicePorts: { diagnoseDefectPhoto: async () => { calls.push(1); return { ok: true, recognised: false }; } } };
  const file = new File([new Uint8Array([0xff, 0xd8, 0xff])], "sheet.jpg", { type: "image/jpeg" });
  const refused = await diagnoseUploadedPhoto({ fields: { file, lotId: `LOT-HACK-${"f".repeat(32)}-${"1".repeat(12)}` } }, deps);
  assert.deepEqual([refused.status, calls.length], [404, 0]);
  const own = await diagnoseUploadedPhoto({ fields: { file, lotId: `LOT-HACK-${principal.sessionId}-${"1".repeat(12)}` } }, deps);
  assert.equal(own.ok, true);
  const job = await diagnoseUploadedPhoto({ fields: { file, lotId: `JOB-HACK-${principal.sessionId}-${"2".repeat(40)}` } }, deps);
  assert.equal(job.ok, true);
});

