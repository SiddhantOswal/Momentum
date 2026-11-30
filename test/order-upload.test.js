import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { planLot } from "../src/commands/plan-lot.js";
import { readOrder } from "../src/commands/read-order.js";
import { createPdfOrderExtractionService } from "../src/google-cloud/order-extraction-service.js";
import { createPurchaseOrderReviewService } from "../src/purchase-order-review.js";
import { createConfiguredServicePorts, createServicePorts } from "../src/service-ports.js";

const ACCOUNT = "a".repeat(32);
const sample = await readFile(new URL("./fixtures/synthetic_POs/PO1_ClientA_single_B1047.pdf", import.meta.url));
const ownOrder = Buffer.from("%PDF-1.7\n1 0 obj <<>> endobj\n%%EOF\n");
const pdf = (bytes) => new File([bytes], "order.pdf", { type: "application/pdf" });
const profile = {
  customerId: "CUSTOMER-TEST-42", boxStyle: "RSC", lengthMm: 520, widthMm: 360, heightMm: 260, ply: 3,
  fluteProfile: "B", topLinerGsm: 125, fluteGsm: 115, innerLinerGsm: 125, linerBf: 18, inkColors: 2, inkCoveragePct: 40,
};
const recorded = { poNumber: "OWN/7", lines: [{ itemCode: "SKU-1", quantity: 100, sourcePage: 1 }] };

/** The real extraction and review services over a recording store, model and upload counter. */
function setup({ open = true, admission = { ok: true, dayWindow: "20261201" }, extraction = recorded, known = true } = {}) {
  const calls = [];
  const resolve = async ({ itemCode, quantity }) => known
    ? { status: "MATCHED", candidates: [], resolvedItemCode: itemCode, orderProfile: { ...profile, itemCode, quantity } }
    : { status: "UNKNOWN_CODE", candidates: [] };
  const extractOrder = createPdfOrderExtractionService({
    storage: {
      createObjectName: (prefix, extension) => `${prefix}/sample${extension}`,
      upload: async ({ name }) => { calls.push(["store", name]); return { gcsUri: `gs://test-bucket/${name}` }; },
      delete: async () => {},
    },
    gemini: { generateJson: async () => { calls.push(["gemini"]); return extraction; } },
    itemCatalog: { resolveOrderLine: resolve },
    allowTestOrderNamespace: true,
  });
  const review = createPurchaseOrderReviewService({ extractOrder, resolveOrderLine: resolve });
  const admit = async ({ principal, photoHash }) => { calls.push(["count", principal.sessionId, photoHash]); return admission; };
  const servicePorts = createServicePorts({
    extractOrder, extractOrderForReview: review.extractForReview, ...(open ? { orderUpload: { admit } } : {}),
  });
  const deps = {
    servicePorts, executionMode: "live-service", principal: { sessionId: ACCOUNT },
    liveStore: { publish: async () => {} },
    purchaseOrderPolicy: { acceptRealOrders: false, extractionAdapterConfigured: true, syntheticOnly: true },
  };
  return { calls, deps };
}
const read = (deps, bytes = ownOrder, orderId = "TEST-OWN/7") =>
  readOrder({ fields: { file: pdf(bytes), orderId, paperType: "RECYCLED", paperSupplier: "SUP-D" } }, deps);

test("with upload switched off, a file outside the samples is refused before anything is counted, stored or read", async () => {
  const { calls, deps } = setup({ open: false });
  const response = await read(deps);
  assert.equal(response.status, 400);
  assert.equal(response.error.message, "Only the approved sample orders can be read.");
  assert.deepEqual(calls, []);
});

test("an uploaded order is counted once, then stored under the account's uploads and read, and no object is named", async () => {
  const { calls, deps } = setup();
  const response = await read(deps);
  assert.equal(response.ok, true, JSON.stringify(response.error));
  assert.deepEqual(calls.map(([name]) => name), ["count", "store", "gemini"]);
  assert.equal(calls[0][1], ACCOUNT);
  assert.match(calls[1][1], new RegExp(`^uploads/${ACCOUNT}/2026-12-01/[0-9a-f-]{36}\\.pdf$`));
  assert.equal(response.lines[0].status, "MATCHED");
  assert.equal(response.sourceDocumentUri, undefined);
  assert.doesNotMatch(JSON.stringify(response), /gs:\/\//);
});

test("a sample order stays under orders/ and uses no upload when upload is switched on", async () => {
  const { calls, deps } = setup({ extraction: { ...recorded, poNumber: "CLA/PO/2026/1047" } });
  const response = await read(deps, sample, "TEST-CLA/PO/2026/1047");
  assert.equal(response.ok, true, JSON.stringify(response.error));
  assert.deepEqual(calls.map(([name]) => name), ["store", "gemini"]);
  assert.equal(calls[0][1], "orders/sample.pdf");
});

test("over the daily limit, nothing is stored or read and the wait is returned", async () => {
  const { calls, deps } = setup({ admission: { ok: false, code: "PHOTO_DAILY_LIMIT_REACHED", retryAfterSeconds: 3600 } });
  const response = await read(deps);
  assert.equal(response.status, 429);
  assert.equal(response.error.retryAfterSeconds, 3600);
  assert.match(response.error.message, /photos and purchase orders/);
  assert.deepEqual(calls.map(([name]) => name), ["count"]);
});

test("a counter that cannot be read refuses the order without storing it", async () => {
  const { calls, deps } = setup({ admission: { ok: false, code: "USAGE_COUNTER_UNAVAILABLE" } });
  const response = await read(deps);
  assert.equal(response.status, 503);
  assert.deepEqual(calls.map(([name]) => name), ["count"]);
});

test("an order ID without TEST- is refused before the upload is counted", async () => {
  for (const orderId of ["OWN/7", ""]) {
    const { calls, deps } = setup();
    const response = await read(deps, ownOrder, orderId);
    assert.equal(response.ok, false);
    assert.equal(response.error.issues[0].code, "test_order_required");
    assert.deepEqual(calls, []);
  }
});

test("an upload needs a signed-in account", async () => {
  const { calls, deps } = setup();
  const response = await read({ ...deps, principal: undefined });
  assert.equal(response.status, 401);
  assert.deepEqual(calls, []);
});

test("an order ID that is not the printed PO number is refused", async () => {
  const { deps } = setup();
  const response = await read(deps, ownOrder, "TEST-OTHER/1");
  assert.equal(response.ok, false);
  assert.equal(response.error.issues[0].code, "purchase_order_mismatch");
});

test("an item outside the catalog stays unmatched for review", async () => {
  const { deps } = setup({ known: false });
  const response = await read(deps);
  assert.equal(response.ok, true, JSON.stringify(response.error));
  assert.equal(response.lines[0].status, "UNKNOWN_CODE");
  assert.equal(response.orderProfile, undefined);
});

test("an uploaded order cannot be planned without its review", async () => {
  const { calls, deps } = setup();
  const response = await planLot({
    fields: { file: pdf(ownOrder), orderId: "TEST-OWN/7", paperType: "RECYCLED", paperSupplier: "SUP-D" },
  }, { ...deps, submitJob: async () => assert.fail("Planning must not start.") });
  assert.equal(response.ok, false);
  assert.ok(response.error.issues.some((issue) => issue.code === "review_required"), JSON.stringify(response.error));
  assert.deepEqual(calls, []);
});

const GATE = {
  PROJECT_ID: "prepagent-hack", BUCKET: "prepagent-hack-data", USTAAD_ENABLE_LIVE_MODEL_CALLS: "true",
  USTAAD_GEMINI_BUDGET_POLICY: "budget-v2",
  GEMINI_BUDGET_LIMITS: JSON.stringify({
    pool: "live", dayLimit: 300, sessionDayLimit: 40, ipDayLimit: 120, minuteLimit: 20, sessionMinuteLimit: 6,
    photoUploads: { perSessionPerDay: 5 },
  }),
  USTAAD_ENABLE_ORDER_UPLOAD: "true", USTAAD_AUTH_MODE: "FIREBASE_SESSION", USTAAD_SYNTHETIC_ONLY: "true", USTAAD_ENABLE_DURABLE_PO_REVIEWS: "true",
};

test("the upload gate opens only with its switch, Google sign-in, test-order restrictions, durable reviews and the daily limit", () => {
  const open = (env) => Boolean(createConfiguredServicePorts({
    env, modelConfig: { modelCallsEnabled: true, testModel: "test", location: "asia-south1" },
    tokenProvider: async () => "test-token",
  }).orderUpload);
  assert.equal(open(GATE), true);
  for (const key of ["USTAAD_ENABLE_ORDER_UPLOAD", "USTAAD_AUTH_MODE", "USTAAD_SYNTHETIC_ONLY", "USTAAD_ENABLE_DURABLE_PO_REVIEWS", "GEMINI_BUDGET_LIMITS"]) {
    const env = { ...GATE };
    delete env[key];
    assert.equal(open(env), false, key);
  }
});
