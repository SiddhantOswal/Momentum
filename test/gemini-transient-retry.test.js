import assert from "node:assert/strict";
import test from "node:test";
import { readDailyGeminiCallCapConfig, withDailyGeminiCallCap } from "../src/daily-gemini-call-cap.js";
import { runAsGeminiCaller } from "../src/gemini-caller-context.js";
import { arcModelSettings } from "../src/arc-model-settings.js";
import { createVertexGeminiClient, VertexGeminiError } from "../src/google-cloud/vertex-gemini-client.js";

const config = readDailyGeminiCallCapConfig({ GEMINI_DAILY_ATTEMPT_CAP: "50" });
const refused = (status) => new VertexGeminiError("VERTEX_GENERATION_FAILED", "The Vertex AI request failed.", { status });

function fixture(outcomes, { deny } = {}) {
  const reservations = [];
  const waits = [];
  let calls = 0;
  const next = async () => {
    const outcome = outcomes[Math.min(calls, outcomes.length - 1)];
    calls += 1;
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };
  const store = {
    scope: "shared-firestore-transaction",
    async reserveAttempt({ role, budget }) {
      if (deny?.(reservations.length)) {
        throw Object.assign(new Error("refused"), { code: "GEMINI_DAILY_CAP_EXCEEDED", budgetCode: "BUDGET_SESSION_RATE_LIMITED" });
      }
      reservations.push({ role, key: budget?.reservationKey });
      return { ok: true };
    },
  };
  const gemini = withDailyGeminiCallCap({ generateContent: next, generateJson: next }, config, {
    store, sleep: async (ms) => { waits.push(ms); }, random: () => 0.5,
  });
  return { gemini, reservations, waits, calls: () => calls };
}

test("a Vertex 429 or 503 is retried, and every attempt is reserved", async () => {
  for (const status of [429, 503]) {
    const run = fixture([refused(status), refused(status), "answer"]);
    assert.equal(await run.gemini.generateJson({ role: "extraction" }), "answer");
    assert.equal(run.calls(), 3);
    assert.equal(run.reservations.length, 3);
    assert.deepEqual(run.waits, [1000, 3000]);
  }
});

test("three refusals are the limit and the Vertex error is returned", async () => {
  const run = fixture([refused(429)]);
  await assert.rejects(run.gemini.generateContent({ role: "photo" }), { code: "VERTEX_GENERATION_FAILED" });
  assert.equal(run.calls(), 3);
});

test("other failures and the answer writer are not retried", async () => {
  for (const [error, role] of [[refused(500), "extraction"], [refused(400), "router"], [refused(429), "writer"],
    [new VertexGeminiError("VERTEX_UNAVAILABLE", "x"), "extraction"]]) {
    const run = fixture([error, "answer"]);
    await assert.rejects(run.gemini.generateContent({ role }), { code: error.code });
    assert.equal(run.calls(), 1, `${role} ${error.detail?.status}`);
  }
});

test("each retry gets its own reservation key derived from the first", async () => {
  const run = fixture([refused(429), "answer"]);
  await runAsGeminiCaller({ nextReservationKey: () => "arcturn1.abc.0" },
    () => run.gemini.generateContent({ role: "router" }));
  assert.deepEqual(run.reservations.map(({ key }) => key), ["arcturn1.abc.0", "arcturn1.abc.0.r2"]);
});

test("a retry the budget refuses ends with the Vertex error, not a budget message", async () => {
  const run = fixture([refused(429), "answer"], { deny: (made) => made >= 1 });
  await assert.rejects(run.gemini.generateJson({ role: "extraction" }), { code: "VERTEX_GENERATION_FAILED" });
  assert.equal(run.calls(), 1);
});

test("a cancelled request stops waiting and sends nothing more", async () => {
  const controller = new AbortController();
  let calls = 0;
  const gemini = withDailyGeminiCallCap({
    generateContent: async () => { calls += 1; controller.abort(); throw refused(429); },
    generateJson: async () => {},
  }, config, { store: { scope: "shared-firestore-transaction", reserveAttempt: async () => ({ ok: true }) } });
  await assert.rejects(gemini.generateContent({ role: "extraction", signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("the Vertex client reports the HTTP status of a refusal", async () => {
  const client = createVertexGeminiClient({
    projectId: "prepagent-hack", tokenProvider: async () => "token",
    fetchImpl: async () => new Response(JSON.stringify({ error: { code: 429 } }), { status: 429 }),
  });
  await assert.rejects(client.generateContent({ role: "router", contents: [{ role: "user", parts: [{ text: "x" }] }] }),
    (error) => error.code === "VERTEX_GENERATION_FAILED" && error.detail.status === 429);
});

test("cancelling during the wait ends it at once", async () => {
  const controller = new AbortController();
  let calls = 0;
  const gemini = withDailyGeminiCallCap({
    generateContent: async () => { calls += 1; setTimeout(() => controller.abort(), 20); throw refused(429); },
    generateJson: async () => {},
  }, config, { store: { scope: "shared-firestore-transaction", reserveAttempt: async () => ({ ok: true }) } });
  const started = performance.now();
  await assert.rejects(gemini.generateContent({ role: "extraction", signal: controller.signal }), { name: "AbortError" });
  assert.ok(performance.now() - started < 500, "the full wait of about a second did not run");
  assert.equal(calls, 1);
});

test("a call that times out is sent and charged once", { timeout: 3000 }, async () => {
  let requests = 0;
  let reservations = 0;
  const router = { ...arcModelSettings.roles.router, timeoutMs: 20 };
  const client = createVertexGeminiClient({
    projectId: "prepagent-hack", tokenProvider: async () => "token",
    settings: { ...arcModelSettings, roles: { ...arcModelSettings.roles, router, extraction: { ...arcModelSettings.roles.extraction, timeoutMs: 20 } } },
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      requests += 1;
      signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  });
  const gemini = withDailyGeminiCallCap(client, config, { store: {
    scope: "shared-firestore-transaction", reserveAttempt: async () => { reservations += 1; return { ok: true }; },
  } });
  await assert.rejects(gemini.generateJson({ role: "extraction", fileUri: "gs://prepagent-hack-data/orders/a.pdf",
    mimeType: "application/pdf", prompt: "Read it", responseSchema: { type: "OBJECT" } }), { code: "VERTEX_UNAVAILABLE" });
  assert.deepEqual([requests, reservations], [1, 1]);
});

test("a refusal with an unreadable body keeps its status", async () => {
  const client = createVertexGeminiClient({
    projectId: "prepagent-hack", tokenProvider: async () => "token",
    fetchImpl: async () => new Response("upstream busy", { status: 503 }),
  });
  await assert.rejects(client.generateContent({ role: "router", contents: [{ role: "user", parts: [{ text: "x" }] }] }),
    (error) => error.code === "VERTEX_GENERATION_FAILED" && error.detail.status === 503);
});
