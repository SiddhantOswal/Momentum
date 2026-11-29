import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { planLot } from "../src/commands/plan-lot.js";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { SAMPLE_DOCUMENTS, SAMPLE_ORDER_CONTEXT } from "../src/synthetic-po-allowlist.js";
import { OrderOperatorFieldsSchema } from "../src/schemas.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { pdfText } from "./helpers/pdf-text.js";

// PO numbers as printed on the five sample files.
const PRINTED = { PO1: "CLA/PO/2026/1047", PO2: "CLA/PO/2026/1052", PO3: "CLP/2026-27/0388", PO4: "CLQ/PUR/0915", PO5: "CLB/PO/2026/219" };

test("every sample order has the context planning needs", () => {
  assert.deepEqual(Object.keys(SAMPLE_ORDER_CONTEXT), Object.keys(SAMPLE_DOCUMENTS));
  for (const [id, context] of Object.entries(SAMPLE_ORDER_CONTEXT)) {
    assert.deepEqual(context, { orderId: `TEST-${PRINTED[id]}`, paperType: "RECYCLED", paperSupplier: "SUP-D" }, id);
    assert.equal(OrderOperatorFieldsSchema.safeParse(context).success, true, id);
  }
});

test("New Lot sends the same context as the server for each sample", async () => {
  const store = await readFile(new URL("../web/src/pages/newlot/store.ts", import.meta.url), "utf8");
  for (const [id, { orderId, paperType, paperSupplier }] of Object.entries(SAMPLE_ORDER_CONTEXT)) {
    const line = store.split("\n").find((text) => text.includes(`id: "${id}"`));
    assert.ok(line?.includes(`context: { orderId: "${orderId}", paperType: "${paperType}", paperSupplier: "${paperSupplier}" }`), id);
  }
});

test("a live plan refuses an order ID that could not be stored, before any paid step", async () => {
  const file = new File([await readFile(new URL("./fixtures/synthetic_POs/PO2_ClientA_multiline.pdf", import.meta.url))], "PO2.pdf", { type: "application/pdf" });
  const spent = [];
  const result = await planLot({
    idempotencyKey: "sample-context-1",
    fields: {
      file, orderId: PRINTED.PO2, paperType: "RECYCLED", paperSupplier: "SUP-D", confirmedItemCode: "PKBX0089", confirmedQuantity: "6000",
      confirmedLineIndex: "1", confirmedSourceLine: "true", conditionsConfirmed: "true", runDate: "2026-11-29", shift: "DAY",
      ambientRhPct: "55", ambientTempC: "26", paperMoisturePct: "7.3", sfSpeedMpm: "48", rollTempC: "162", gumApplication: "HIGH",
      gumViscositySec: "32", pastingPressure: "MED", dryingHours: "5", printSpeedSpm: "60",
    },
  }, {
    executionMode: "live-service", hackathonAuth: { enabled: false }, demoMode: false,
    purchaseOrderPolicy: { acceptRealOrders: false, syntheticOnly: true, extractionAdapterConfigured: true },
    servicePorts: { geminiUsage: { admitPlan: async () => { spent.push("plan count"); return { ok: true }; } } },
    submitJob: async () => { spent.push("planned"); return { ok: true }; },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "VALIDATION_ERROR");
  assert.match(result.error.issues[0].message, /TEST-/);
  assert.equal(result.error.issues[0].field, "orderId");
  assert.deepEqual(spent, []);
});

test("the job card says which order details are sample defaults", async () => {
  const sample = structuredClone(jobSheetFixture);
  Object.assign(sample.order, SAMPLE_ORDER_CONTEXT.PO2);
  assert.match(pdfText(await renderJobSheetPdf(sample)), /Paper type and supplier: sample defaults, not printed on the order/);
  assert.doesNotMatch(pdfText(await renderJobSheetPdf(jobSheetFixture)), /sample default/);
  const changed = async (fields) => pdfText(await renderJobSheetPdf({ ...sample, order: { ...sample.order, ...fields } }));
  assert.match(await changed({ paperType: "VIRGIN" }), /Paper supplier: sample default, not printed on the order/);
  assert.match(await changed({ paperSupplier: "SUP-A" }), /Paper type: sample default, not printed on the order/);
  assert.doesNotMatch(await changed({ paperType: "VIRGIN", paperSupplier: "SUP-A" }), /sample default/);
});
