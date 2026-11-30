import test from "node:test";
import assert from "node:assert/strict";
import { canApprove, createUserSessionAuth, isSessionPrincipal } from "../src/user-session-auth.js";

const NOW = Date.parse("2026-11-21T10:00:00Z");
const token = "aaa.bbb.ccc";
const claims = (over = {}) => ({ uid: "u1", aud: "prepagent-hack", email: "Om@Gmail.com", email_verified: true, name: "Om", auth_time: NOW / 1000 - 30, exp: NOW / 1000 + 3600, firebase: { sign_in_provider: "google.com" }, ...over });
const fakeAuth = (decoded, { cookieFails = false } = {}) => ({
  verifyIdToken: async () => decoded,
  createSessionCookie: async (t, o) => { if (cookieFails) throw new Error("x"); return `session-for-${t}-${o.expiresIn}`; },
  verifySessionCookie: async (c) => { if (c !== "good") throw new Error("revoked"); return decoded; },
});
test("a recent Google sign-in on an approved account gets a session cookie", async () => {
  const auth = createUserSessionAuth({ auth: fakeAuth(claims()), projectId: "prepagent-hack", now: () => NOW });
  const r = await auth.startSession(token);
  assert.equal(r.ok, true);
  assert.equal(r.principal.role, "manager");
  assert.equal(r.principal.email, "om@gmail.com");
  assert.match(r.cookie, /^session-for-aaa\.bbb\.ccc-432000000$/);
  assert.ok(isSessionPrincipal(r.principal));
  assert.ok(canApprove(r.principal));
});

test("unverified, non-Google, stale or wrong-project sign-ins are refused", async () => {
  const start = (c) => createUserSessionAuth({ auth: fakeAuth(c), projectId: "prepagent-hack", now: () => NOW }).startSession(token);
  assert.equal((await start(claims({ email: "" }))).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await start(claims({ email_verified: false }))).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await start(claims({ firebase: { sign_in_provider: "password" } }))).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await start(claims({ auth_time: NOW / 1000 - 3600 }))).error.code, "RECENT_SIGN_IN_REQUIRED");
  assert.equal((await start(claims({ aud: "other" }))).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await createUserSessionAuth({ auth: fakeAuth(claims()), projectId: "prepagent-hack", now: () => NOW }).startSession("nope")).error.code, "VALIDATION_ERROR");
});

test("a verified Google account on any domain receives manager access with a stable account scope", async () => {
  for (const email of ["new.user@Gmail.com", "returning@google.com", "judge@university.edu.sg", "planner@Example.co.in"]) {
    const auth = createUserSessionAuth({ auth: fakeAuth(claims({ email })), projectId: "prepagent-hack", now: () => NOW });
    const start = await auth.startSession(token);
    const resumed = await auth.authenticate("good");
    assert.equal(start.ok && resumed.ok, true);
    assert.equal(start.principal.role, "manager");
    assert.equal(canApprove(resumed.principal), true);
    assert.match(start.principal.sessionId, /^[a-f0-9]{32}$/);
    assert.equal(start.principal.sessionId, resumed.principal.sessionId);
  }
});

test("session cookies are verified per request and expired cookies are refused", async () => {
  const auth = createUserSessionAuth({ auth: fakeAuth(claims({ email: "op@google.com" })), projectId: "prepagent-hack", now: () => NOW });
  const ok = await auth.authenticate("good");
  assert.equal(ok.principal.role, "manager");
  assert.equal(ok.principal.expiresAt, NOW / 1000 + 3600);
  assert.equal(canApprove(ok.principal), true);
  const expired = createUserSessionAuth({ auth: fakeAuth(claims({ exp: NOW / 1000 })), projectId: "prepagent-hack", now: () => NOW });
  assert.equal((await expired.authenticate("good")).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await auth.authenticate("revoked")).error.code, "INVALID_AUTHENTICATION");
  assert.equal((await auth.authenticate(undefined)).error.code, "AUTHENTICATION_REQUIRED");
});

test("an unconfigured auth refuses clearly", async () => {
  const auth = createUserSessionAuth({});
  assert.equal(auth.configured, false);
  assert.equal((await auth.authenticate("good")).error.code, "AUTHENTICATION_NOT_CONFIGURED");
});

test("a session check that cannot reach the identity provider does not end the session", async () => {
  const failing = (code) => createUserSessionAuth({ projectId: "prepagent-hack", now: () => NOW,
    auth: { ...fakeAuth(claims()), verifySessionCookie: async () => { throw Object.assign(new Error("x"), { code }); } } });
  for (const code of ["auth/internal-error", "app/network-error", "app/network-timeout"]) {
    const result = await failing(code).authenticate("good");
    assert.deepEqual([result.status, result.error.code], [503, "IDENTITY_PROVIDER_UNAVAILABLE"], code);
  }
  for (const code of ["auth/session-cookie-expired", "auth/session-cookie-revoked", "auth/user-disabled", undefined]) {
    const result = await failing(code).authenticate("good");
    assert.deepEqual([result.status, result.error.code], [401, "INVALID_AUTHENTICATION"], String(code));
  }
});

test("a failed public key download keeps the session, and a bad signature still ends it", async () => {
  const failing = (message) => createUserSessionAuth({ projectId: "prepagent-hack", now: () => NOW,
    auth: { ...fakeAuth(claims()), verifySessionCookie: async () => { throw Object.assign(new Error(message), { code: "auth/argument-error" }); } } });
  assert.equal((await failing("Error fetching public keys for Google certs: timeout").authenticate("good")).status, 503);
  assert.equal((await failing("Firebase session cookie has invalid signature.").authenticate("good")).status, 401);
});
