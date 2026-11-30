import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { exitCode, REQUIRED_INTEGRATIONS, runPreflight } from "../tools/release-preflight.mjs";
import { startIndexServer, stopAllStarted } from "./helpers/server.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TOOL = join(ROOT, "tools/release-preflight.mjs");
const SECRET = "eyJTEST.sessionCookieValue.donotprint";
const scratch = mkdtempSync(join(tmpdir(), "preflight-test-"));
after(async () => {
  rmSync(scratch, { recursive: true, force: true });
  await stopAllStarted();
});

function cookieFile(name = "cookie", content = SECRET, mode = 0o600) {
  const path = join(scratch, name);
  writeFileSync(path, `${content}\n`);
  chmodSync(path, mode);
  return path;
}

// The smallest JPEG structure the sanitizer accepts unchanged; the byte before the end marker makes each distinct.
const jpeg = (n, extra = []) => Buffer.from([
  0xff, 0xd8, ...extra,
  0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00,
  0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, n, 0xff, 0xd9,
]);
const EXIF = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

const unavailable = { status: "unavailable", reason: "not_connected" };
const empty = { status: "empty", reason: "no_plan" };
const month = (value) => ({
  month: value, lots: 0, boxes: 0,
  mainDefect: Object.fromEntries(["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK"].map((d) => [d, { lots: 0, sharePct: null }])),
});
const MODEL_ROWS = ["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK"]
  .map((defect) => ({ defect, r2: null, sampleCount: null, useClass: "advisory" }));

function healthyState() {
  return {
    publicStatus: { ok: true, authorizationMode: "FIREBASE_SESSION", modelAcceptance: { status: "accepted", evaluationId: "TEST" } },
    status: {
      ok: true, syntheticOnlyModeEnabled: true,
      runtimeAvailability: {
        jobCreationAvailable: true, jobSheetPersistenceAvailable: true, durableIdempotencyConfigured: true,
        liveModelCallsEnabled: true, orderUploadOpen: true,
        dailyGeminiCallCap: { enforced: true, policy: "budget-v2" },
        geminiBudget: { available: true, callsLeftToday: 12 },
      },
      integrations: Object.fromEntries(REQUIRED_INTEGRATIONS.map((name) => [name, true])),
      modelVersions: { state: "verified" },
    },
    insights: {
      ok: true, version: "insights-page-v1", generatedAt: "2026-12-04T02:00:00.000Z", timeZone: "Asia/Kolkata", today: "2026-12-04",
      sections: {
        latestPlan: empty, models: { status: "ready", data: { split: null, rows: MODEL_ROWS } },
        history: { status: "ready", data: { basis: "modeled", months: [5, 6, 7, 8, 9, 10, 11].map((m) => month(`2026-${String(m).padStart(2, "0")}`)) } },
        softwareChecks: unavailable, photoAccuracy: unavailable, jobCard: { status: "empty", reason: "no_approved_plan" },
        delivery: empty, planning: empty, capacity: unavailable,
      },
    },
    photo: (n) => jpeg(n),
    signedOutInsights: 401,
  };
}

async function fakeService(change = () => {}) {
  const state = healthyState();
  change(state);
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({ method: request.method, url: request.url, cookie: request.headers.cookie });
    const signedIn = request.headers.cookie === `__Host-momentum-session=${SECRET}`;
    const send = (status, body, headers = { "Content-Type": "application/json" }) => {
      response.writeHead(status, headers);
      response.end(Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    const path = request.url;
    if (path === "/health") return send(200, { ok: true, mode: "cloud-run", executionMode: "live-service" });
    if (path === "/api/status") return send(200, signedIn ? state.status : state.publicStatus);
    if (path === "/api/auth/config") return send(200, { enabled: true, provider: "firebase-google" });
    if (path === "/login") return send(200, {});
    if (path === "/app/") return send(302, {}, { Location: "/login" });
    if (path === "/insights/page" && !signedIn) return send(state.signedOutInsights, {});
    if (!signedIn) return send(401, { ok: false });
    if (path === "/api/auth/me") return send(200, { ok: true });
    if (path === "/insights/page") return send(200, state.insights);
    if (path === "/evidence/approved-photos") {
      return send(200, { ok: true, photos: Array.from({ length: 10 }, (_, i) => {
        const id = `photo-${String(i + 1).padStart(2, "0")}`;
        return { id, imageUrl: `/evidence/approved-photos/${id}/image` };
      }) });
    }
    const image = /^\/evidence\/approved-photos\/photo-(\d\d)\/image$/.exec(path);
    if (image) return send(200, state.photo(Number(image[1])), { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" });
    return send(404, {});
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  server.unref();
  return { base: `http://127.0.0.1:${server.address().port}`, requests };
}

const byName = (results) => Object.fromEntries(results.map((result) => [result.name, result]));
const failed = (results) => results.filter((result) => result.status === "FAIL").map((result) => result.name);

test("without a cookie the public checks run and every signed-in check is NOT RUN", async () => {
  const { base, requests } = await fakeService();
  const results = await runPreflight({ base });
  assert.deepEqual(failed(results), []);
  assert.deepEqual(results.filter((r) => r.status === "PASS").map((r) => r.name),
    ["health", "public status", "sign-in configuration", "sign-in page", "signed-out refusals"]);
  assert.deepEqual(results.filter((r) => r.status === "NOT RUN").map((r) => r.name),
    ["session", "status flags", "model versions", "Gemini calls left for this account", "insights page", "approved photos", "budget-v2 counters"]);
  assert.ok(requests.every((r) => r.method === "GET" && r.cookie === undefined));
  assert.equal(exitCode(results), 0);
  assert.equal(exitCode(results, { requireAll: true }), 2);
});

test("with a session every signed-in check passes and the cookie is not in the results", async () => {
  const { base } = await fakeService();
  const results = await runPreflight({ base, cookieFile: cookieFile() });
  assert.deepEqual(failed(results), []);
  assert.equal(byName(results)["approved photos"].status, "PASS");
  assert.equal(byName(results)["insights page"].status, "PASS");
  assert.ok(!JSON.stringify(results).includes(SECRET));
});

const faults = [
  ["a flag off on the revision", "status flags", (s) => { s.status.integrations.queryMonthlyHistory = false; }, /queryMonthlyHistory is off/],
  ["order upload closed", "status flags", (s) => { delete s.status.runtimeAvailability.orderUploadOpen; }, /order upload is off/],
  ["unverified models", "model versions", (s) => { s.status.modelVersions.state = "unverified"; }, /unverified/],
  ["no Gemini calls left", "Gemini calls left for this account", (s) => { s.status.runtimeAvailability.geminiBudget.callsLeftToday = 0; }, /0 calls/],
  ["a failed Insights source", "insights page", (s) => { s.insights.sections.history = { status: "unavailable", reason: "source_failed" }; }, /history source_failed/],
  ["a photo that keeps its metadata", "approved photos", (s) => { s.photo = (n) => jpeg(n, n === 3 ? EXIF : []); }, /photo-03/],
  ["a repeated photo", "approved photos", (s) => { s.photo = (n) => jpeg(Math.min(n, 9)); }, /9 distinct/],
  ["detail shown without a session", "public status", (s) => { s.publicStatus.integrations = {}; }, /integrations/],
  ["Insights open without a session", "signed-out refusals", (s) => { s.signedOutInsights = 200; }, /insights\/page answered 200/],
];
for (const [label, name, change, detail] of faults) {
  test(`${label} fails the preflight`, async () => {
    const { base } = await fakeService(change);
    const results = await runPreflight({ base, cookieFile: cookieFile() });
    assert.deepEqual(failed(results), [name]);
    assert.match(byName(results)[name].detail, detail);
    assert.equal(exitCode(results), 1);
  });
}

test("an integration meant to be off passes only when it is off", async () => {
  const off = await fakeService((s) => { s.status.integrations.diagnoseDefectPhoto = false; });
  const expected = { cookieFile: cookieFile(), expectOff: ["diagnoseDefectPhoto"] };
  assert.deepEqual(failed(await runPreflight({ base: off.base, ...expected })), []);
  const on = await fakeService();
  assert.deepEqual(failed(await runPreflight({ base: on.base, ...expected })), ["status flags"]);
});

test("the pitch check requires a planned lot and an approved card", async () => {
  const { base } = await fakeService();
  const results = await runPreflight({ base, cookieFile: cookieFile(), requireLot: true });
  assert.match(byName(results)["insights page"].detail, /not ready: latestPlan, jobCard/);
});

test("a cookie file that is unsafe or refused is never used or quoted", async () => {
  const { base, requests } = await fakeService();
  const cases = [
    [cookieFile("open", SECRET, 0o644), /chmod 600/],
    [cookieFile("malformed", `${SECRET}; other=1`), /only the value/],
    [join(ROOT, "package.json"), /inside a git repository/],
    [join(scratch, "absent"), /cannot be opened/],
  ];
  for (const [path, detail] of cases) {
    const results = await runPreflight({ base, cookieFile: path });
    assert.match(byName(results).session.detail, detail);
    assert.equal(byName(results)["insights page"].status, "NOT RUN");
    assert.ok(!JSON.stringify(results).includes(SECRET));
  }
  assert.ok(requests.every((r) => r.cookie === undefined));
  const expired = await runPreflight({ base, cookieFile: cookieFile("expired", "an.expired.cookie") });
  assert.match(byName(expired).session.detail, /answered 401/);
});

test("a request error is reported without its message", async () => {
  const { base } = await fakeService();
  const results = await runPreflight({
    base, cookieFile: cookieFile(),
    fetchImpl: async (url, options) => {
      if (options.headers.Cookie) throw new TypeError(`bad header ${options.headers.Cookie}`);
      return fetch(url, options);
    },
  });
  assert.ok(failed(results).includes("session"));
  assert.ok(!JSON.stringify(results).includes(SECRET));
});

test("the cookie is not sent over plain http to another host", async () => {
  await assert.rejects(runPreflight({ base: "http://momentum.example" }), /https/);
});

test("the session cookie goes only to this service's own hosts", async () => {
  const sent = [];
  const fetchImpl = async (url) => { sent.push(url); return new Response("{}", { status: 404 }); };
  for (const base of [
    "https://momentum.example", "https://evil.run.app", "https://momentum-ai.cloud.run.evil.test",
    "https://momentum-26mwt2n7ba-el.a.run.app.evil.test", "https://prepagent-26mwt2n7ba-el.a.run.app",
    "https://momentum-999999999999.asia-south1.run.app", "https://momentum-ai.cloud.run:8443",
  ]) {
    await assert.rejects(runPreflight({ base, cookieFile: cookieFile(), fetchImpl }), /BASE must be/, base);
  }
  assert.deepEqual(sent, []);
  for (const base of [
    "https://momentum-ai.cloud.run", "https://momentum-26mwt2n7ba-el.a.run.app",
    "https://arc-test---momentum-26mwt2n7ba-el.a.run.app", "https://rc---momentum-514663464609.asia-south1.run.app",
  ]) {
    await runPreflight({ base, fetchImpl });
  }
});

test("a failed public check keeps the cookie back and leaves the signed-in checks NOT RUN", async () => {
  const { base, requests } = await fakeService((s) => { s.signedOutInsights = 200; });
  const results = await runPreflight({ base, cookieFile: cookieFile() });
  assert.deepEqual(failed(results), ["signed-out refusals"]);
  for (const name of ["session", "status flags", "insights page", "approved photos"]) {
    assert.deepEqual([byName(results)[name].status, byName(results)[name].detail], ["NOT RUN", "a public check failed"]);
  }
  assert.ok(requests.every((r) => r.cookie === undefined));
});

const limits = { dayLimit: 300, dayCostCapInr: 800, reserve: { units: 80 } };
function firestore(units) {
  const urls = [];
  return {
    urls,
    fetchImpl: async (url) => {
      urls.push(url);
      const value = url.includes("cost_day") ? units.cost : units.day;
      return value === undefined ? new Response("{}", { status: 404 })
        : Response.json({ fields: { units: { integerValue: String(value) }, policyVersion: { stringValue: "budget-v2" } } });
    },
  };
}

async function budget(units, given = limits) {
  const { base } = await fakeService();
  const store = firestore(units);
  const results = await runPreflight({
    base, budgetToken: async () => "token", limits: given, firestoreUrl: "https://firestore.test/documents",
    // 20:00 UTC on 3 December is 4 December in India.
    now: () => Date.UTC(2026, 11, 3, 20),
    fetchImpl: (url, options) => (url.startsWith(base) ? fetch(url, options) : store.fetchImpl(url)),
  });
  return { result: byName(results)["budget-v2 counters"], urls: store.urls };
}

test("budget counters are read for the IST day and compared with the limits", async () => {
  const { result, urls } = await budget({ day: 50, cost: 120_500_000 });
  assert.deepEqual(urls, [
    "https://firestore.test/documents/budget_counters/live_day_all_20261204",
    "https://firestore.test/documents/budget_counters/live_cost_day_all_20261204",
  ]);
  assert.equal(result.status, "PASS");
  assert.match(result.detail, /50 attempts, Rs 120\.50; 170 ordinary and 250 total attempts left, Rs 679\.50/);
});

test("a spent cap or a used day limit fails, and a missing counter is said to be missing", async () => {
  assert.equal((await budget({ day: 10, cost: 800_000_000 })).result.status, "FAIL");
  assert.equal((await budget({ day: 300, cost: 1 })).result.status, "FAIL");
  const none = await budget({}, undefined);
  assert.match(none.result.detail, /no document/);
});

test("signed-out checks hold against the real server", async () => {
  const { port } = await startIndexServer({
    PATH: process.env.PATH, K_SERVICE: "momentum", PROJECT_ID: "prepagent-hack",
    USTAAD_AUTH_MODE: "FIREBASE_SESSION", USTAAD_PUBLIC_ORIGIN: "https://momentum.example",
    USTAAD_FIREBASE_WEB_API_KEY: "test-web-key-not-a-real-one", USTAAD_FIREBASE_AUTH_DOMAIN: "test.firebaseapp.com", USTAAD_FIREBASE_WEB_APP_ID: "1:1:web:1",
  });
  const byCheck = byName(await runPreflight({ base: `http://127.0.0.1:${port}` }));
  for (const name of ["health", "public status", "sign-in configuration", "sign-in page", "signed-out refusals"]) {
    assert.equal(byCheck[name].status, "PASS", `${name}: ${byCheck[name].detail}`);
  }
});

test("the command exits non-zero on a failure, writes results and never prints the cookie", async () => {
  const run = promisify(execFile);
  const cli = (base, ...args) => run(process.execPath, [TOOL, ...args], { env: { PATH: process.env.PATH, BASE: base } })
    .then((out) => ({ code: 0, ...out }), (error) => error);
  const healthy = await fakeService();
  const out = join(scratch, "out");
  const passing = await cli(healthy.base, "--cookie-file", cookieFile(), "--out", out);
  assert.equal(passing.code, 0, passing.stdout + passing.stderr);
  assert.match(passing.stdout, /NOT RUN {2}budget-v2 counters/);
  const broken = await fakeService((s) => { s.status.modelVersions.state = "mismatch"; });
  const failing = await cli(broken.base, "--cookie-file", cookieFile());
  assert.equal(failing.code, 1);
  assert.match(failing.stdout, /FAIL {5}model versions/);
  assert.equal((await cli(healthy.base, "--require-all")).code, 2);
  for (const text of [passing.stdout, passing.stderr, failing.stdout, failing.stderr, readFileSync(join(out, "preflight.json"), "utf8")]) {
    assert.ok(!text.includes(SECRET));
  }
});
