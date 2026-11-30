import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createVertexGeminiClient } from "../src/google-cloud/vertex-gemini-client.js";
import { arcConfig } from "../src/arc/turn-runner.js";
import { ARC_MODEL_ROLES, arcModelSettings, loadArcModelSettings } from "../src/arc-model-settings.js";
import { sanitizePhoto } from "../src/photo-sanitize.js";
import { RECORDED_ROLES, recordedModelText, runRecordedRole, vertexPayload } from "./fixtures/gemini-recorded-roles.js";

const config = JSON.parse(readFileSync(new URL("../config/arc-models.json", import.meta.url), "utf8"));
const before = JSON.parse(readFileSync(new URL("./fixtures/gemini-requests-before-settings.json", import.meta.url), "utf8"));
const contents = [{ role: "user", parts: [{ text: "Which lot is next?" }] }];
const tools = [{ functionDeclarations: [{ name: "getLotStatus", parameters: { type: "OBJECT" } }] }];
const RAI5_SAFETY = ["HARM_CATEGORY_HATE_SPEECH", "HARM_CATEGORY_DANGEROUS_CONTENT", "HARM_CATEGORY_HARASSMENT", "HARM_CATEGORY_SEXUALLY_EXPLICIT"]
  .map((category) => ({ category, threshold: "BLOCK_MEDIUM_AND_ABOVE", method: "PROBABILITY" }));

function recordingClient(payload, requests = [], options = {}) {
  return createVertexGeminiClient({
    projectId: "prepagent-hack", tokenProvider: async () => "test-token", ...options,
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), body: JSON.parse(init.body) });
      return Response.json(typeof payload === "function" ? payload() : payload);
    },
  });
}

function callFor(client, role) {
  const settings = arcModelSettings.roles[role];
  if (["extraction", "photo"].includes(role)) {
    return client.generateJson({ role, fileUri: "gs://prepagent-hack-data/orders/a.pdf", mimeType: "application/pdf", prompt: "Read it", responseSchema: { type: "OBJECT" } });
  }
  if (settings.functionCallingMode === "ANY") return client.generateContent({ role, contents, tools, allowedFunctionNames: ["getLotStatus"] });
  if (settings.functionCallingMode === "AUTO") return client.generateContent({ role, contents, tools });
  return client.generateContent({ role, contents });
}

/** Settings whose every role times out after a few milliseconds. */
const hurried = { ...arcModelSettings, roles: Object.fromEntries(Object.entries(arcModelSettings.roles)
  .map(([role, r]) => [role, { ...r, timeoutMs: 20 }])) };
const unanswered = ({ signal }) => new Promise((_resolve, reject) => {
  signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
});

test("each role carries a time-out, and Arc's summary deadline matches the summary role", () => {
  for (const [role, { timeoutMs }] of Object.entries(config.roles)) assert.ok(timeoutMs > 0 && timeoutMs <= arcConfig.requestTimeoutMs, role);
  assert.equal(config.roles.summary.timeoutMs, arcConfig.summaryTimeoutMs);
  // The explanation is asked twice at most, and both must fit the 60 second route limit.
  assert.ok(config.roles.explanation.timeoutMs * 2 < 60_000);
  for (const role of ["extraction", "photo"]) assert.ok(config.roles[role].timeoutMs < 60_000, role);
  const { timeoutMs: _unset, ...router } = config.roles.router;
  assert.throws(() => loadArcModelSettings({ config: { ...config, roles: { ...config.roles, router } } }));
});

test("a request that gets no answer ends as VERTEX_UNAVAILABLE at the role's time-out", { timeout: 3000 }, async () => {
  const stalledBody = async ({ signal }) => ({ ok: true, status: 200, json: () => unanswered({ signal }) });
  for (const fetchImpl of [(_url, init) => unanswered(init), (_url, init) => stalledBody(init)]) {
    const client = createVertexGeminiClient({ projectId: "prepagent-hack", tokenProvider: async () => "t", settings: hurried, fetchImpl });
    for (const role of ["router", "extraction"]) {
      await assert.rejects(callFor(client, role), { name: "VertexGeminiError", code: "VERTEX_UNAVAILABLE" });
    }
  }
  const noToken = createVertexGeminiClient({ projectId: "prepagent-hack", settings: hurried, tokenProvider: unanswered,
    fetchImpl: async () => assert.fail("no request without a token") });
  await assert.rejects(callFor(noToken, "writer"), { code: "VERTEX_UNAVAILABLE" });
});

test("each role waits for its own time-out", { timeout: 3000 }, async () => {
  const settings = { ...hurried, roles: { ...hurried.roles, writer: { ...hurried.roles.writer, timeoutMs: 400 } } };
  const client = createVertexGeminiClient({ projectId: "prepagent-hack", tokenProvider: async () => "t", settings,
    fetchImpl: (_url, init) => unanswered(init) });
  const started = performance.now();
  await assert.rejects(callFor(client, "writer"), { code: "VERTEX_UNAVAILABLE" });
  assert.ok(performance.now() - started >= 350);
});

test("a caller that cancels is not reported as a time-out", { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const client = createVertexGeminiClient({ projectId: "prepagent-hack", tokenProvider: async () => "t",
    fetchImpl: (_url, init) => { setTimeout(() => controller.abort(), 5); return unanswered(init); } });
  await assert.rejects(client.generateContent({ role: "router", contents, tools, allowedFunctionNames: ["getLotStatus"], signal: controller.signal }),
    { name: "AbortError" });
});

test("a client is refused when a role has no time-out", () => {
  const { timeoutMs: _unset, ...router } = arcModelSettings.roles.router;
  assert.throws(() => createVertexGeminiClient({ projectId: "prepagent-hack",
    settings: { ...arcModelSettings, roles: { ...arcModelSettings.roles, router } } }), TypeError);
});

test("the settings file holds the RAI-5 safety block and the ADR-0008 thinking levels per role", () => {
  assert.equal(config.version, "arc-models-v1");
  assert.deepEqual(config.safetySettings, RAI5_SAFETY);
  assert.deepEqual(Object.keys(config.roles).sort(), [...ARC_MODEL_ROLES].sort());
  assert.deepEqual(Object.fromEntries(Object.entries(config.roles).map(([role, r]) => [role, [r.model, r.location, r.thinkingLevel, r.functionCallingMode]])), {
    extraction: ["gemini-3.5-flash", "asia-south1", "MEDIUM", null],
    explanation: ["gemini-3.5-flash", "asia-south1", "MEDIUM", null],
    photo: ["gemini-3.5-flash", "asia-south1", "MEDIUM", null],
    router: ["gemini-3.5-flash-lite", "asia-south1", "MINIMAL", "ANY"],
    writer: ["gemini-3.5-flash", "asia-south1", "LOW", null],
    summary: ["gemini-3.5-flash", "asia-south1", "LOW", null],
    agent: ["gemini-3.5-flash", "asia-south1", "MEDIUM", "AUTO"],
  });
  for (const role of Object.values(config.roles)) assert.equal(role.includeThoughts, false);
});

test("the settings loader rejects thinkingBudget, a missing harm category and an unblocked threshold", () => {
  const withRole = (patch) => ({ ...config, roles: { ...config.roles, writer: { ...config.roles.writer, ...patch } } });
  assert.throws(() => loadArcModelSettings({ config: withRole({ thinkingBudget: 1024 }) }));
  assert.throws(() => loadArcModelSettings({ config: { ...config, safetySettings: config.safetySettings.slice(1) } }));
  assert.throws(() => loadArcModelSettings({ config: { ...config, safetySettings: [{ ...RAI5_SAFETY[0], threshold: "BLOCK_NONE" }, ...RAI5_SAFETY.slice(1)] } }));
  assert.throws(() => loadArcModelSettings({ config: { ...config, safetySettings: [RAI5_SAFETY[0], ...RAI5_SAFETY.slice(0, 3)] } }));
});

test("every role sends safetySettings, the thinking setting and its system instruction, and never thinkingBudget", async () => {
  for (const role of ARC_MODEL_ROLES) {
    const requests = [];
    const text = ["extraction", "photo"].includes(role) ? "{}" : "ok";
    await callFor(recordingClient(vertexPayload(text), requests), role);
    assert.equal(requests.length, 1, role);
    const { url, body } = requests[0];
    const settings = config.roles[role];
    assert.deepEqual(body.safetySettings, RAI5_SAFETY, `${role} must send explicit safetySettings`);
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: settings.thinkingLevel, includeThoughts: false }, role);
    assert.equal(JSON.stringify(body).includes("thinkingBudget"), false, role);
    assert.equal(body.generationConfig.maxOutputTokens, settings.maxOutputTokens, role);
    assert.equal(body.generationConfig.temperature, settings.temperature ?? undefined, role);
    assert.match(url, new RegExp(`/locations/asia-south1/publishers/google/models/${settings.model}:generateContent$`), role);
    if (settings.prompt === null) assert.equal(body.systemInstruction, undefined, role);
    else assert.deepEqual(body.systemInstruction, { parts: [{ text: readFileSync(new URL(`../prompts/${settings.prompt}/system.txt`, import.meta.url), "utf8").replace(/\n$/, "") }] }, role);
  }
});

test("a call without a configured role is refused before any request", async () => {
  const requests = [];
  const client = recordingClient(vertexPayload("ok"), requests);
  await assert.rejects(client.generateContent({ contents }), { code: "INVALID_GENERATION_REQUEST" });
  await assert.rejects(client.generateContent({ role: "toString", contents }), { code: "INVALID_GENERATION_REQUEST" });
  await assert.rejects(client.generateJson({ fileUri: "gs://prepagent-hack-data/a.pdf", mimeType: "application/pdf", prompt: "x", responseSchema: {} }), { code: "INVALID_GENERATION_REQUEST" });
  assert.equal(requests.length, 0);
});

test("function-calling mode comes from the role; ANY needs declared allowedFunctionNames", async () => {
  const requests = [];
  const client = recordingClient(vertexPayload("ok"), requests);
  await client.generateContent({ role: "router", contents, tools, allowedFunctionNames: ["getLotStatus"] });
  assert.deepEqual(requests[0].body.toolConfig, { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["getLotStatus"] } });
  await client.generateContent({ role: "agent", contents, tools });
  assert.deepEqual(requests[1].body.toolConfig, { functionCallingConfig: { mode: "AUTO" } });
  for (const call of [
    { role: "router", contents, tools },
    { role: "router", contents, tools, allowedFunctionNames: [] },
    { role: "router", contents, tools, allowedFunctionNames: ["approveJob"] },
    { role: "agent", contents, tools, allowedFunctionNames: ["getLotStatus"] },
    { role: "writer", contents, tools },
    { role: "writer", contents, allowedFunctionNames: ["getLotStatus"] },
  ]) {
    await assert.rejects(client.generateContent(call), { code: "INVALID_GENERATION_REQUEST" }, JSON.stringify(call));
  }
  assert.equal(requests.length, 2);
});

test("the system instruction counts toward the request size limit", async () => {
  const settings = loadArcModelSettings();
  const large = { ...settings, roles: { ...settings.roles, writer: { ...settings.roles.writer, systemInstruction: "x".repeat(65000) } } };
  const requests = [];
  const client = recordingClient(vertexPayload("ok"), requests, { settings: large });
  await assert.rejects(client.generateContent({ role: "writer", contents: [{ role: "user", parts: [{ text: "y".repeat(1000) }] }] }), { code: "INVALID_GENERATION_REQUEST" });
  assert.equal(requests.length, 0);
});

const promptBlocked = {
  promptFeedback: { blockReason: "SAFETY", safetyRatings: [{ category: "HARM_CATEGORY_DANGEROUS_CONTENT", probability: "HIGH", blocked: true }] },
  usageMetadata: { promptTokenCount: 9, totalTokenCount: 9 },
};
const responseBlocked = {
  candidates: [{ finishReason: "SAFETY", safetyRatings: [
    { category: "HARM_CATEGORY_HARASSMENT", probability: "MEDIUM", blocked: true },
    { category: "HARM_CATEGORY_HATE_SPEECH", probability: "NEGLIGIBLE" },
  ] }],
  usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 0, totalTokenCount: 9 },
};

test("a blocked prompt and a blocked answer map to GEMINI_SAFETY_BLOCKED, not an empty response", async () => {
  for (const [payload, blockedAt, categories] of [
    [promptBlocked, "prompt", ["HARM_CATEGORY_DANGEROUS_CONTENT"]],
    [responseBlocked, "response", ["HARM_CATEGORY_HARASSMENT"]],
  ]) {
    for (const role of ["writer", "extraction"]) {
      const usage = [];
      const client = recordingClient(payload);
      const call = role === "writer"
        ? client.generateContent({ role, contents, onUsage: (u) => usage.push(u) })
        : client.generateJson({ role, fileUri: "gs://prepagent-hack-data/a.pdf", mimeType: "application/pdf", prompt: "x", responseSchema: {}, onUsage: (u) => usage.push(u) });
      await assert.rejects(call, (error) => {
        assert.equal(error.code, "GEMINI_SAFETY_BLOCKED");
        assert.notEqual(error.code, "VERTEX_EMPTY_RESPONSE");
        assert.deepEqual({ ...error.detail }, { blockedAt, reason: "SAFETY", categories });
        return true;
      });
      assert.equal(usage.length, 1, "a blocked call is still metered");
    }
  }
});

test("other block and tool finish reasons get their own codes", async () => {
  const cases = [
    ["PROHIBITED_CONTENT", "GEMINI_SAFETY_BLOCKED"],
    ["SPII", "GEMINI_SAFETY_BLOCKED"],
    ["RECITATION", "GEMINI_RESPONSE_BLOCKED"],
    ["MALFORMED_FUNCTION_CALL", "GEMINI_TOOL_CALL_INVALID"],
  ];
  for (const [finishReason, code] of cases) {
    await assert.rejects(recordingClient({ candidates: [{ finishReason }] }).generateContent({ role: "writer", contents }), { code }, finishReason);
  }
  await assert.rejects(recordingClient({ candidates: [{ finishReason: "STOP" }] }).generateContent({ role: "writer", contents }), { code: "VERTEX_EMPTY_RESPONSE" });
});

function withoutNewSettings(body) {
  const { safetySettings, systemInstruction, ...rest } = structuredClone(body);
  delete rest.generationConfig.thinkingConfig;
  return rest;
}

test("extraction, explanation and photo send the same request as before apart from the new settings, and parse the same fields", async () => {
  for (const role of RECORDED_ROLES) {
    const requests = [];
    const client = recordingClient(vertexPayload(recordedModelText[role]), requests, { model: "gemini-3.5-flash", location: "asia-south1" });
    const result = await runRecordedRole(role, client);
    const previous = before.roles[role];
    assert.equal(requests.length, previous.requests.length, role);
    assert.equal(requests[0].url, previous.requests[0].url, role);
    const expected = structuredClone(previous.requests[0].body);
    // Approved photos are sent inline, not by object path (ADR-0018).
    const inline = expected.contents[0].parts[0].inlineData;
    if (inline) {
      const photo = readFileSync(new URL("./fixtures/synthetic_POs/PO5_ClientB_scanned.jpg", import.meta.url));
      inline.data = Buffer.from(sanitizePhoto(new Uint8Array(photo)).bytes).toString("base64");
    }
    // An upload's object name is derived from the account, the day and the photo's hash (ADR-0018).
    const stored = expected.contents[0].parts[0].fileData;
    if (stored?.fileUri.endsWith("<upload object>")) {
      assert.match(requests[0].body.contents[0].parts[0].fileData.fileUri, /^gs:\/\/prepagent-hack-data\/uploads\/0{32}\/2026-11-21\/[0-9a-f-]{36}\.jpg$/);
      stored.fileUri = requests[0].body.contents[0].parts[0].fileData.fileUri;
    }
    assert.deepEqual(withoutNewSettings(requests[0].body), expected, role);
    assert.deepEqual(requests[0].body.safetySettings, RAI5_SAFETY, role);
    const { generation, ...parsed } = result;
    assert.deepEqual(parsed, previous.result, role);
    const promptRole = role.startsWith("photo") ? "photo" : role;
    assert.deepEqual(generation, { settingsVersion: "arc-models-v1", promptVersion: `${promptRole}/v1` }, role);
  }
});

test("a photo reaches Vertex from exactly one of an object URI or inline bytes", async () => {
  const requests = [];
  const client = recordingClient(vertexPayload("{}"), requests);
  const call = { role: "photo", mimeType: "image/jpeg", prompt: "look", responseSchema: { type: "OBJECT" } };
  await client.generateJson({ ...call, inlineData: new Uint8Array([1, 2, 3]) });
  assert.deepEqual(requests[0].body.contents[0].parts[0], { inlineData: { mimeType: "image/jpeg", data: "AQID" } });
  for (const source of [{}, { inlineData: new Uint8Array() }, { inlineData: "AQID" },
    { inlineData: new Uint8Array([1]), fileUri: "gs://prepagent-hack-data/a.jpg" }]) {
    await assert.rejects(client.generateJson({ ...call, ...source }), { name: "VertexGeminiError" });
  }
  assert.equal(requests.length, 1);
});
