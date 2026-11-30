import assert from "node:assert/strict";
import test from "node:test";
import { diagnoseApprovedPhotoTool } from "../src/arc/tools/diagnose-approved-photo.js";
import { namingGeminiFailure } from "../src/arc/tools/gemini-failure.js";
import { readOrderTool } from "../src/arc/tools/read-order.js";
import { createDefectDiagnosisService } from "../src/google-cloud/defect-diagnosis-service.js";
import { createApprovedPhotoService } from "../src/google-cloud/approved-photo-service.js";
import { createPdfOrderExtractionService } from "../src/google-cloud/order-extraction-service.js";
import { VertexGeminiError } from "../src/google-cloud/vertex-gemini-client.js";
import inventory from "../config/approved-photos.json" with { type: "json" };
import { jpeg } from "./fixtures/photos.js";

const refusal = () => { throw new VertexGeminiError("VERTEX_GENERATION_FAILED", "provider detail", { status: 429 }); };
const pdf = { size: 5, name: "t.pdf", type: "application/pdf", arrayBuffer: async () => new Uint8Array([37, 80, 68, 70, 45]).buffer };

async function captured(work) {
  const lines = [];
  const original = console.error;
  console.error = (line) => lines.push(String(line));
  try { return { result: await work(), lines }; } finally { console.error = original; }
}

test("an order Gemini could not read is reported to Arc as a Gemini failure, not a records failure", async () => {
  const service = createPdfOrderExtractionService({
    storage: { createObjectName: () => "orders/x.pdf", upload: async () => ({ gcsUri: "gs://prepagent-hack-data/orders/x.pdf", generation: "1" }), delete: async () => {} },
    gemini: { generateJson: async () => refusal() },
    itemCatalog: { getOrderProfile: async () => assert.fail("no catalog read") },
  });
  const { result } = await captured(() => service({ file: pdf }));
  assert.equal(result.error.code, "SERVICE_UNAVAILABLE");
  assert.equal(result.error.reasonCode, "VERTEX_GENERATION_FAILED");
  assert.equal(namingGeminiFailure(result).error.code, "VERTEX_GENERATION_FAILED");
});

test("a storage failure keeps its own code", () => {
  const stored = { ok: false, error: { code: "SERVICE_UNAVAILABLE", reasonCode: "STORAGE_UPLOAD_FAILED", message: "x" } };
  assert.equal(namingGeminiFailure(stored), stored);
  const success = { ok: true };
  assert.equal(namingGeminiFailure(success), success);
});

test("a failed approved-photo call is logged and names Gemini in Arc", async () => {
  const photo = inventory.photos[0];
  const service = createApprovedPhotoService({
    storage: { getMetadata: async () => { throw new VertexGeminiError("VERTEX_GENERATION_FAILED", "provider detail", { status: 429 }); }, download: async () => {} },
    gemini: { generateJson: async () => refusal() }, inventory, model: "gemini-3.5-flash",
  });
  const { result, lines } = await captured(() => diagnoseApprovedPhotoTool.execute({ photoId: photo.id }, { deps: { servicePorts: { classifyApprovedPhoto: service.classify } } }));
  assert.equal(result.error.code, "VERTEX_GENERATION_FAILED");
  assert.deepEqual(JSON.parse(lines[0]), { event: "approved_photo_failed", photoId: photo.id, code: "VERTEX_GENERATION_FAILED", status: 429 });
  assert.doesNotMatch(lines.join(""), /provider detail/);
});

test("the order tool reports a Gemini failure and a safety block under their own codes", async () => {
  for (const reasonCode of ["VERTEX_GENERATION_FAILED", "GEMINI_SAFETY_BLOCKED"]) {
    const result = await readOrderTool.execute({ sampleId: "PO1" }, {
      key: "effect.read.1", principal: { sessionId: "a".repeat(32) },
      deps: {
        executionMode: "live-service", purchaseOrderPolicy: { syntheticOnly: true }, liveStore: { publish: async () => {} },
        servicePorts: { extractOrderForReview: async () => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE", reasonCode, message: "x" } }) },
      },
    });
    assert.equal(result.error.code, reasonCode);
  }
});

test("a failed upload diagnosis is logged without provider text", async () => {
  const service = createDefectDiagnosisService({ storage: { upload: async () => ({}) }, gemini: { generateJson: async () => refusal() }, bucket: "prepagent-hack-data", model: "gemini-3.5-flash", admit: async () => ({ ok: true, dayWindow: "20261130" }) });
  const { result, lines } = await captured(() => service.diagnose({ bytes: jpeg(), principal: { sessionId: "a".repeat(32) } }));
  assert.equal(result.error.reasonCode, "VERTEX_GENERATION_FAILED");
  assert.deepEqual(JSON.parse(lines[0]), { event: "defect_diagnosis_failed", code: "VERTEX_GENERATION_FAILED", status: 429 });
});

test("a failed upload clean-up does not hide that Gemini was the failure", async () => {
  const service = createPdfOrderExtractionService({
    storage: { createObjectName: () => "orders/x.pdf", upload: async () => ({ gcsUri: "gs://prepagent-hack-data/orders/x.pdf", generation: "1" }), delete: async () => { throw new Error("delete refused"); } },
    gemini: { generateJson: async () => refusal() },
    itemCatalog: { getOrderProfile: async () => assert.fail("no catalog read") },
  });
  const { result } = await captured(() => service({ file: pdf }));
  assert.equal(result.error.reasonCode, "VERTEX_GENERATION_FAILED");
  assert.match(result.error.message, /temporary document cleanup/);
});
