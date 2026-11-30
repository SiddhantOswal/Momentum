// One signed-in account cannot run database queries without limit, and never limits another.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createAccountQueryLimit, QUERY_ROUTES, QUERY_TOOLS } from "../src/account-query-limit.js";
import { createToolRegistry } from "../src/arc/tools/index.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";
import { startIndexServer, stopAllStarted } from "./helpers/server.js";

const HOUR = 60 * 60 * 1000;
const [A, B] = [{ sessionId: "a" }, { sessionId: "b" }];

test("the hourly limit refuses with the wait, frees as requests age, and leaves other accounts alone", () => {
  let at = 0;
  const limit = createAccountQueryLimit({ limits: { perHour: 2, perDay: 10 }, now: () => at });
  assert.equal(limit.take(A), undefined);
  at = 10 * 60 * 1000;
  assert.equal(limit.take(A), undefined);
  const refused = limit.take(A);
  assert.deepEqual([refused.status, refused.error.code, refused.error.retryAfterSeconds], [429, "ACCOUNT_QUERY_LIMIT", 50 * 60]);
  assert.match(refused.error.message, /Try again in 50 minutes\./);
  assert.equal(limit.take(B), undefined);
  at = HOUR;
  assert.equal(limit.take(A), undefined);
});

test("the daily limit holds when the hour is clear", () => {
  let at = 0;
  const limit = createAccountQueryLimit({ limits: { perHour: 5, perDay: 3 }, now: () => at });
  for (let i = 0; i < 3; i += 1) { at = i * 2 * HOUR; assert.equal(limit.take(A), undefined); }
  at = 8 * HOUR;
  assert.equal(limit.take(A).error.retryAfterSeconds, 16 * 60 * 60);
  at = 24 * HOUR;
  assert.equal(limit.take(A), undefined);
});

test("a presenter account is not counted", () => {
  const limit = createAccountQueryLimit({ limits: { perHour: 1, perDay: 1 }, isExempt: (principal) => principal === A });
  for (let i = 0; i < 3; i += 1) assert.equal(limit.take(A), undefined);
  assert.equal(limit.take(B), undefined);
  assert.equal(limit.take(B).status, 429);
});

test("with both windows full the wait covers the longer one", () => {
  let at = 0;
  const limit = createAccountQueryLimit({ limits: { perHour: 2, perDay: 2 }, now: () => at });
  limit.take(A); limit.take(A);
  assert.equal(limit.take(A).error.retryAfterSeconds, 24 * 60 * 60);
});

test("limits that are not positive whole numbers are refused", () => {
  assert.throws(() => createAccountQueryLimit({ limits: { perHour: 0, perDay: 1 } }), RangeError);
});

const PROJECT_ID = "prepagent-hack";
const ORIGIN = "https://momentum.example";

async function account(uid) {
  const auth = createUserSessionAuth({ projectId: PROJECT_ID, auth: {
    verifyIdToken: async () => assert.fail("Expected a session cookie."),
    createSessionCookie: async () => assert.fail("Expected an existing session."),
    verifySessionCookie: async () => ({
      uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: PROJECT_ID, email: `${uid}@example.org`,
      email_verified: true, firebase: { sign_in_provider: "google.com" },
    }),
  } });
  return (await auth.authenticate(uid)).principal;
}

const PER_HOUR = JSON.parse(readFileSync(new URL("../config/account-limits.json", import.meta.url), "utf8")).databaseQueries.perHour;

test("over HTTP the data request after the hourly limit is refused for that account only", async (t) => {
  t.after(stopAllStarted);
  const { port } = await startIndexServer({
    PATH: process.env.PATH, K_SERVICE: "momentum", PROJECT_ID, USTAAD_AUTH_MODE: "FIREBASE_SESSION",
    USTAAD_PUBLIC_ORIGIN: ORIGIN, USTAAD_SYNTHETIC_ONLY: "true",
  }, { entry: "test/fixtures/google-server.mjs" });
  const read = (uid, path = "/conditions/current?shift=DAY") => fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { Origin: ORIGIN, Cookie: `__Host-momentum-session=${uid}` },
  });
  for (let i = 0; i < PER_HOUR; i += 1) assert.equal((await read("heavy")).status, 200, `request ${i + 1}`);
  const refused = await read("heavy");
  assert.equal(refused.status, 429);
  assert.equal((await refused.json()).error.code, "ACCOUNT_QUERY_LIMIT");
  assert.ok(Number(refused.headers.get("retry-after")) > 0);
  assert.equal((await read("other")).status, 200);
  assert.equal((await read("heavy", "/api/lots")).status, 200, "pages that run no query stay available");
  for (const route of QUERY_ROUTES) {
    const response = await fetch(`http://127.0.0.1:${port}${route}`, {
      method: route === "/conditions/current" ? "GET" : "POST",
      headers: { Origin: ORIGIN, Cookie: "__Host-momentum-session=heavy", "Content-Type": "application/json" },
      ...(route === "/conditions/current" ? {} : { body: "{}" }),
    });
    assert.equal(response.status, 429, route);
  }
});

test("a presenter account named in the settings is not counted by the running server", async (t) => {
  t.after(stopAllStarted);
  const { port } = await startIndexServer({
    PATH: process.env.PATH, K_SERVICE: "momentum", PROJECT_ID, USTAAD_AUTH_MODE: "FIREBASE_SESSION",
    USTAAD_PUBLIC_ORIGIN: ORIGIN, USTAAD_SYNTHETIC_ONLY: "true", USTAAD_PITCH_RESERVE_ACCOUNTS: "vip@university.edu.sg",
  }, { entry: "test/fixtures/google-server.mjs" });
  for (let i = 0; i < PER_HOUR + 2; i += 1) {
    const response = await fetch(`http://127.0.0.1:${port}/conditions/current?shift=DAY`, {
      headers: { Origin: ORIGIN, Cookie: "__Host-momentum-session=vip" },
    });
    assert.equal(response.status, 200, `request ${i + 1}`);
  }
});

test("Arc receives the same limit as the routes", () => {
  const server = readFileSync(new URL("../index.mjs", import.meta.url), "utf8");
  assert.match(server, /const commandDeps = Object\.freeze\(\{\s*accountQueryLimit,/);
});

test("an Arc data tool stops at the same account limit, and other tools do not", async () => {
  const principal = await account("analyst");
  const limit = createAccountQueryLimit({ limits: { perHour: 1, perDay: 5 } });
  assert.equal(limit.take(principal), undefined);
  const registry = createToolRegistry({
    principal, session: { sessionId: principal.sessionId, jobIds: [], activeLotIds: [] },
    deps: { accountQueryLimit: limit, servicePorts: { findSeenBefore: async () => assert.fail("Refused before the query.") } },
  });
  const refused = await registry.execute("search_defect_history", { defect: "WARP", ambientRhPct: 60 });
  assert.equal(refused.error.code, "ACCOUNT_QUERY_LIMIT");
  assert.deepEqual([...QUERY_TOOLS], ["query_metric", "search_defect_history"]);
  assert.notEqual((await registry.execute("list_samples", {})).error?.code, "ACCOUNT_QUERY_LIMIT");
});
