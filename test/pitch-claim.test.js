import assert from "node:assert/strict";
import test from "node:test";
import { createHmac } from "node:crypto";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { readGeminiBudgetConfig } from "../src/gemini-budget-config.js";
import { createFirestoreBudgetStore } from "../src/google-cloud/firestore-budget-store.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { createPitchClaimExchange, createPitchReserveEligibility, hasPitchReserveClaim, PITCH_RESERVE_GRANT } from "../src/pitch-claim.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";

const KEY = "a".repeat(64);
const SECRET = "c0de".repeat(16);
const SESSION_MS = 7200_000;
const AUDIENCE = "https://momentum.example";
const OTHER_AUDIENCE = "https://arc-test---momentum.example";

function authenticator(clock, signingKey = KEY) {
  return createHackathonDemoAuthenticator({
    mode: "HACKATHON_DEMO", signingKey, syntheticOnly: true, auditEnabled: true, now: () => clock.now,
  });
}

const sign = (payload) => {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${createHmac("sha256", Buffer.from(KEY, "hex")).update(body).digest("base64url")}`;
};
const payloadOf = (token) => JSON.parse(Buffer.from(token.split(".")[0], "base64url").toString());

test("a plain session carries no pitch claim", () => {
  const auth = authenticator({ now: Date.now() });
  assert.equal(hasPitchReserveClaim(auth.authenticate(auth.issue(AUDIENCE), AUDIENCE).principal), false);
  assert.equal(hasPitchReserveClaim(undefined), false);
});

test("granting keeps the session and its expiry, and the new cookie verifies with the claim", () => {
  const auth = authenticator({ now: Date.now() });
  const plain = auth.issue(AUDIENCE);
  const claimed = auth.grant(plain, PITCH_RESERVE_GRANT, AUDIENCE);
  const before = auth.authenticate(plain, AUDIENCE).principal;
  const after = auth.authenticate(claimed, AUDIENCE);
  assert.equal(after.ok, true);
  assert.equal(after.principal.sessionId, before.sessionId);
  assert.equal(after.principal.expiresAt, before.expiresAt);
  assert.equal(hasPitchReserveClaim(after.principal), true);
  assert.equal(after.principal.role, "hackathon-participant");
});

test("a pitch claim cannot be forged", () => {
  const clock = { now: Date.now() };
  const auth = authenticator(clock);
  const claimed = auth.grant(auth.issue(AUDIENCE), PITCH_RESERVE_GRANT, AUDIENCE);
  const payload = payloadOf(claimed);
  const edited = Buffer.from(JSON.stringify({ ...payload, sid: "b".repeat(32) })).toString("base64url");
  assert.equal(auth.authenticate(`${edited}.${claimed.split(".")[1]}`, AUDIENCE).ok, false);
  const plain = auth.issue(AUDIENCE);
  const withGrant = Buffer.from(JSON.stringify({ ...payloadOf(plain), grants: ["pitch_reserve"] })).toString("base64url");
  assert.equal(auth.authenticate(`${withGrant}.${plain.split(".")[1]}`, AUDIENCE).ok, false);
  assert.equal(auth.authenticate(sign(payload), AUDIENCE).ok, true);
  // Signed correctly but malformed: a v1 policy with grants, unknown or extra grants, an empty list.
  assert.equal(auth.authenticate(sign({ ...payload, policy: "HACKATHON_DEMO:v1" }), AUDIENCE).ok, false);
  assert.equal(auth.authenticate(sign({ ...payload, grants: ["pitch_reserve", "approve"] }), AUDIENCE).ok, false);
  assert.equal(auth.authenticate(sign({ ...payload, grants: ["approve"] }), AUDIENCE).ok, false);
  assert.equal(auth.authenticate(sign({ ...payload, grants: [] }), AUDIENCE).ok, false);
  assert.equal(authenticator(clock, "d".repeat(64)).authenticate(claimed, AUDIENCE).ok, false);
  assert.equal(hasPitchReserveClaim({ sessionId: "a".repeat(32), grants: ["pitch_reserve"] }), false);
});

test("a claimed cookie cannot be replayed after it expires", () => {
  const clock = { now: Date.now() };
  const auth = authenticator(clock);
  const claimed = auth.grant(auth.issue(AUDIENCE), PITCH_RESERVE_GRANT, AUDIENCE);
  clock.now += SESSION_MS - 1000;
  assert.equal(auth.authenticate(claimed, AUDIENCE).ok, true);
  clock.now += 1000;
  assert.equal(auth.authenticate(claimed, AUDIENCE).ok, false);
});

test("granting needs a valid session and a known grant", () => {
  const clock = { now: Date.now() };
  const auth = authenticator(clock);
  assert.equal(auth.grant("garbage", PITCH_RESERVE_GRANT, AUDIENCE), undefined);
  assert.equal(auth.grant(auth.issue(AUDIENCE), "approve", AUDIENCE), undefined);
  const expired = auth.issue(AUDIENCE);
  clock.now += SESSION_MS;
  assert.equal(auth.grant(expired, PITCH_RESERVE_GRANT, AUDIENCE), undefined);
});

test("the claim keeps the session's audience, and a session for another origin cannot be claimed", () => {
  const auth = authenticator({ now: Date.now() });
  const claimed = auth.grant(auth.issue(AUDIENCE), PITCH_RESERVE_GRANT, AUDIENCE);
  assert.equal(payloadOf(claimed).aud, AUDIENCE);
  assert.equal(auth.authenticate(claimed, OTHER_AUDIENCE).ok, false);
  assert.equal(auth.grant(auth.issue(OTHER_AUDIENCE), PITCH_RESERVE_GRANT, AUDIENCE), undefined);
  assert.equal(auth.grant(auth.issue(AUDIENCE), PITCH_RESERVE_GRANT, undefined), undefined);
});

test("the exchange matches only the exact code and reports unconfigured when the secret is missing", () => {
  const exchange = createPitchClaimExchange(SECRET);
  assert.equal(exchange.configured, true);
  assert.equal(exchange.matches(SECRET), true);
  for (const wrong of [SECRET.slice(1), `${SECRET}0`, SECRET.toUpperCase(), "", undefined, null, 42, { toString: () => SECRET }, [SECRET]]) {
    assert.equal(exchange.matches(wrong), false);
  }
  for (const missing of [undefined, "", "   ", 42]) {
    const off = createPitchClaimExchange(missing);
    assert.equal(off.configured, false);
    assert.equal(off.matches(SECRET), false);
    assert.equal(off.matches(""), false);
  }
});

test("the budget store lets a claimed cookie spend the reserve and refuses a plain one", async () => {
  const clock = { now: Date.parse("2026-12-04T04:00:00Z") };
  const auth = authenticator(clock);
  const config = readGeminiBudgetConfig({
    USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
    GEMINI_BUDGET_LIMITS: JSON.stringify({
      pool: "live", dayLimit: 3, sessionDayLimit: 3, ipDayLimit: 3, minuteLimit: 50, sessionMinuteLimit: 50,
      reserve: { units: 2, windowStart: "2026-12-04T00:00:00+08:00", windowEnd: "2026-12-04T23:59:59+08:00", grant: "pitch_reserve", sessionDayLimit: 3 },
    }),
  });
  const store = createFirestoreBudgetStore({
    projectId: "prepagent-hack", fetchImpl: fakeFirestore().fetchImpl, tokenProvider: async () => "t", limits: config.limits, now: () => clock.now,
  });
  let keys = 0;
  const reserve = (principal) => store.reserve({ principal, ipKey: "0123456789abcdef", purpose: "order_extraction", reservationKey: `k-${++keys}` });
  const plain = auth.authenticate(auth.issue(AUDIENCE), AUDIENCE).principal;
  const claimed = auth.authenticate(auth.grant(auth.issue(AUDIENCE), PITCH_RESERVE_GRANT, AUDIENCE), AUDIENCE).principal;
  assert.equal((await reserve(plain)).ok, true);
  assert.equal((await reserve(plain)).code, "BUDGET_RESERVED_FOR_PITCH");
  assert.equal((await reserve(claimed)).usedPitchReserve, true);
});

test("the exchange never exposes the secret", () => {
  const exchange = createPitchClaimExchange(SECRET);
  assert.equal(JSON.stringify(exchange).includes(SECRET), false);
  assert.equal(Object.getOwnPropertyNames(exchange).some((name) => exchange[name] === SECRET), false);
});

test("only an eligible Google account can use the reserve during its window", async () => {
  const projectId = "prepagent-hack";
  let now = Date.parse("2026-12-04T04:00:00Z");
  const config = readGeminiBudgetConfig({
    USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
    GEMINI_BUDGET_LIMITS: JSON.stringify({
      pool: "live", dayLimit: 3, sessionDayLimit: 3, ipDayLimit: 3, minuteLimit: 10, sessionMinuteLimit: 10,
      reserve: { units: 2, windowStart: "2026-12-04T11:00:00+08:00", windowEnd: "2026-12-04T13:00:00+08:00", grant: "pitch_reserve", sessionDayLimit: 2 },
    }),
  });
  const eligible = createPitchReserveEligibility(" Presenter@Gmail.com ");
  const google = createUserSessionAuth({
    projectId, now: () => now,
    auth: {
      verifyIdToken: async () => assert.fail("Expected a session cookie."),
      createSessionCookie: async () => assert.fail("Expected an existing session."),
      verifySessionCookie: async (uid) => ({
        uid, exp: Math.floor(now / 1000) + 86400, aud: projectId,
        email: `${uid}@gmail.com`, email_verified: true, firebase: { sign_in_provider: "google.com" },
      }),
    },
  });
  const { principal: presenter } = await google.authenticate("presenter");
  const { principal: attendee } = await google.authenticate("attendee");
  assert.equal(presenter.role, attendee.role);
  assert.equal(eligible({ ...presenter }), false);
  const store = createFirestoreBudgetStore({
    projectId, fetchImpl: fakeFirestore().fetchImpl, tokenProvider: async () => "t",
    limits: config.limits, now: () => now, hasPitchClaim: eligible,
  });
  let keys = 0;
  const reserve = (principal) => store.reserve({ principal, ipKey: "0123456789abcdef", purpose: "order_extraction", reservationKey: `google-${++keys}` });
  assert.equal((await reserve(attendee)).ok, true);
  assert.equal((await reserve(attendee)).code, "BUDGET_RESERVED_FOR_PITCH");
  assert.equal((await reserve(presenter)).usedPitchReserve, true);
  now += 3601_000;
  const after = await reserve(presenter);
  assert.equal(after.reserveWindowActive, false);
  assert.equal(after.ok, false);
});

test("a presenter on any domain can be listed for the reserve, and a value that is not an address is refused", async () => {
  const projectId = "prepagent-hack";
  const google = createUserSessionAuth({
    projectId,
    auth: {
      verifyIdToken: async () => assert.fail("Expected a session cookie."),
      createSessionCookie: async () => assert.fail("Expected an existing session."),
      verifySessionCookie: async (uid) => ({
        uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId,
        email: `${uid}@university.edu.sg`, email_verified: true, firebase: { sign_in_provider: "google.com" },
      }),
    },
  });
  const eligible = createPitchReserveEligibility("Presenter@University.edu.sg");
  assert.equal(eligible((await google.authenticate("presenter")).principal), true);
  assert.equal(eligible((await google.authenticate("attendee")).principal), false);
  for (const raw of ["presenter", "presenter@", "presenter@domain", "a b@example.com"]) {
    assert.throws(() => createPitchReserveEligibility(raw), TypeError, raw);
  }
});
