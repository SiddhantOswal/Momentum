import test from "node:test";
import assert from "node:assert/strict";
import { createDefectDiagnosisService, identifyPhotoMimeType } from "../src/google-cloud/defect-diagnosis-service.js";
import { createCloudStorageClient } from "../src/google-cloud/storage-client.js";
import { exifSegment, jpeg as buildJpeg, png as buildPng } from "./fixtures/photos.js";

const jpeg = buildJpeg();
const png = buildPng();
const principal = { sessionId: "a".repeat(32) };
const answerFor = (patch = {}) => ({ isCorrugatedBoard: true, label: "DELAM", severity: "MEDIUM", visibleSigns: ["Liner lifting at the edge"], ...patch });
const make = (answer = answerFor(), { calls = [], admission = { ok: true, dayWindow: "20261121" }, uploadError } = {}) => createDefectDiagnosisService({
  bucket: "prepagent-hack-data", model: "gemini-test",
  now: () => new Date("2026-11-21T10:00:00Z"),
  admit: async (request) => { calls.push({ admit: request.photoHash }); return admission; },
  storage: { upload: async (object) => { calls.push({ upload: object }); if (uploadError) throw uploadError; } },
  gemini: { generateJson: async (request) => { calls.push({ gemini: request.fileUri }); if (answer instanceof Error) throw answer; return answer; } },
});
const steps = (calls) => calls.map((call) => Object.keys(call)[0]);

test("recognises photo types by their bytes only", () => {
  assert.equal(identifyPhotoMimeType(jpeg), "image/jpeg");
  assert.equal(identifyPhotoMimeType(png), "image/png");
  assert.equal(identifyPhotoMimeType(new TextEncoder().encode("%PDF-1.7 not a photo")), undefined);
});

test("cleans the photo, admits it, stores it privately, then asks Gemini", async () => {
  const calls = [];
  const result = await make(answerFor(), { calls }).diagnose({ bytes: buildJpeg({ extra: [exifSegment("GPS 18.52")] }), principal });
  assert.equal(result.ok, true);
  assert.deepEqual(result.diagnosis, { label: "DELAM", severity: "MEDIUM", visibleSigns: ["Liner lifting at the edge"] });
  assert.deepEqual(steps(calls), ["admit", "upload", "gemini"]);
  const { name, bytes } = calls[1].upload;
  assert.match(name, new RegExp(`^uploads/${principal.sessionId}/2026-11-21/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.jpg$`));
  assert.deepEqual(bytes, jpeg, "the stored object has no metadata");
  assert.equal(calls[2].gemini, `gs://prepagent-hack-data/${name}`);
});

test("the response holds no storage address and no model figure", async () => {
  for (const answer of [answerFor(), answerFor({ isCorrugatedBoard: false })]) {
    const result = await make(answer).diagnose({ bytes: jpeg, principal });
    assert.doesNotMatch(JSON.stringify(result), /gs:\/\/|uploads\/|confidence|modelUsage/);
    assert.deepEqual(result.photo, { contentType: "image/jpeg" });
  }
});

test("a photo that is not corrugated board gets a plain retake message", async () => {
  const result = await make(answerFor({ isCorrugatedBoard: false, label: "NONE", severity: "LOW" })).diagnose({ bytes: png, principal });
  assert.equal(result.ok, true);
  assert.equal(result.recognised, false);
  assert.equal(result.diagnosis, undefined);
  assert.match(result.message, /closer photo/);
});

test("a refused file is never admitted, stored or sent", async () => {
  const calls = [];
  const service = make(answerFor(), { calls });
  const cases = [
    [new TextEncoder().encode("%PDF-1.7 something long"), "Upload a JPEG, PNG or WebP photo up to 8 MiB."],
    [new Uint8Array(), "Upload a JPEG, PNG or WebP photo up to 8 MiB."],
    [new Uint8Array(8 * 1024 * 1024 + 1), "Upload a JPEG, PNG or WebP photo up to 8 MiB."],
    [jpeg.subarray(0, jpeg.length - 2), "This photo file could not be read. Choose another JPEG, PNG or WebP photo."],
    [buildJpeg({ width: 9000 }), "This photo is too large. Use one up to 8192 pixels on each side."],
  ];
  for (const [bytes, message] of cases) {
    assert.deepEqual((await service.diagnose({ bytes, principal })).error, { code: "VALIDATION_ERROR", message });
  }
  assert.deepEqual(calls, []);
});

test("without a signed-in session nothing is admitted, stored or sent", async () => {
  const calls = [];
  assert.equal((await make(answerFor(), { calls }).diagnose({ bytes: jpeg })).ok, false);
  assert.deepEqual(calls, []);
});

test("past the daily limit the upload is 429 and nothing is stored or sent", async () => {
  const calls = [];
  const result = await make(answerFor(), { calls, admission: { ok: false, code: "PHOTO_DAILY_LIMIT_REACHED", retryAfterSeconds: 120 } }).diagnose({ bytes: jpeg, principal });
  assert.deepEqual([result.status, result.error.code, result.error.retryAfterSeconds], [429, "PHOTO_DAILY_LIMIT_REACHED", 120]);
  assert.deepEqual(steps(calls), ["admit"]);
});

test("when the upload count cannot be read nothing is stored or sent", async () => {
  const calls = [];
  const result = await make(answerFor(), { calls, admission: { ok: false, code: "BUDGET_UNAVAILABLE" } }).diagnose({ bytes: jpeg, principal });
  assert.equal(result.error.code, "SERVICE_UNAVAILABLE");
  assert.deepEqual(steps(calls), ["admit"]);
});

test("sending the same photo again reuses its stored object", async () => {
  const calls = [];
  const exists = Object.assign(new Error("exists"), { code: "CLOUD_STORAGE_OBJECT_EXISTS" });
  assert.equal((await make(answerFor(), { calls }).diagnose({ bytes: jpeg, principal })).ok, true);
  assert.equal((await make(answerFor(), { calls, uploadError: exists }).diagnose({ bytes: jpeg, principal })).ok, true);
  assert.equal(calls[1].upload.name, calls[4].upload.name);
  assert.equal(calls[0].admit, calls[3].admit);
});

test("the storage client reports an existing object apart from a failed upload", async () => {
  const client = (status) => createCloudStorageClient({ bucket: "prepagent-hack-data", tokenProvider: async () => "token",
    fetchImpl: async () => new Response(JSON.stringify({ error: {} }), { status }) });
  const upload = { name: "uploads/a.jpg", contentType: "image/jpeg", bytes: jpeg };
  await assert.rejects(client(412).upload(upload), { code: "CLOUD_STORAGE_OBJECT_EXISTS" });
  await assert.rejects(client(500).upload(upload), { code: "CLOUD_STORAGE_UPLOAD_FAILED" });
});

test("a storage failure or malformed model output presents no result", async () => {
  const calls = [];
  const failed = await make(answerFor(), { calls, uploadError: new Error("offline") }).diagnose({ bytes: jpeg, principal });
  assert.equal(failed.error.code, "SERVICE_UNAVAILABLE");
  assert.deepEqual(steps(calls), ["admit", "upload"]);
  assert.equal((await make({ label: "MAYBE" }).diagnose({ bytes: jpeg, principal })).error.code, "SERVICE_UNAVAILABLE");
});

test("a blocked photo says it was not checked", async () => {
  const blocked = Object.assign(new Error("blocked"), { code: "GEMINI_SAFETY_BLOCKED" });
  const result = await make(blocked).diagnose({ bytes: jpeg, principal });
  assert.equal(result.error.message, "Gemini blocked this photo, so it was not checked. Try another photo.");
});
