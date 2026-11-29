// A job whose item or quantity differs from the order line as read says so on the record.
import assert from "node:assert/strict";
import test from "node:test";
import { createJobCoordinator } from "../src/job-coordinator.js";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { createPurchaseOrderReviewService } from "../src/purchase-order-review.js";
import { createTraceRegistry } from "../src/trace-registry.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { pdfText } from "./helpers/pdf-text.js";

const file = new TextEncoder().encode("%PDF-1.7 order");
const operatorFields = { orderId: "TEST-PO-1", paperType: "VIRGIN", paperSupplier: "SUPPLIER-TEST" };
const profile = (itemCode, quantity) => ({ ...jobSheetFixture.order, ...operatorFields, itemCode, quantity });

async function plannedOrder({ itemCode, quantity }) {
  const review = createPurchaseOrderReviewService({
    extractOrder: async () => ({
      ok: true, agent: "extractOrder", source: "mock-demo", isRealModelPrediction: false,
      purchaseOrderDocument: { poNumber: "PO-TEST-1", buyer: "Test buyer", deliveryDate: "05-12-2026" },
      documentMissingFields: [], missingFields: [], needsClarification: false, lineSelectionRequired: false,
      lines: [{
        lineIndex: 0, sourcePage: 1, extractedItemCode: "SKU-TEST-42", quantity: 100, status: "MATCHED",
        catalogStatus: "MATCHED", candidates: [], resolvedItemCode: "SKU-TEST-42", orderProfile: profile("SKU-TEST-42", 100),
      }],
    }),
    resolveOrderLine: async (line) => ({
      status: "MATCHED", candidates: [], resolvedItemCode: line.selectedItemCode ?? line.itemCode,
      orderProfile: profile(line.selectedItemCode ?? line.itemCode, line.quantity),
    }),
  });
  const read = await review.extractForReview({ file: new File([file], "order.pdf", { type: "application/pdf" }), operatorFields });
  assert.equal(read.ok, true, JSON.stringify(read.error));
  const result = await createJobCoordinator({
    services: {
      confirmPurchaseOrderReview: review.confirmReview,
      extractOrder: async () => { throw new Error("the stored review is used"); },
      currentConditions: async () => { throw new Error("manual conditions are used"); },
      predictRisk: async () => ({ ok: true, ...jobSheetFixture.baseline.risk }),
      optimizeRisk: async () => ({ ok: true, baseline: jobSheetFixture.baseline, best: jobSheetFixture.recommended, changes: [], savings: jobSheetFixture.savings }),
      findSimilarRuns: async () => ({ ok: true, evidence: [] }),
      explainRisk: async () => ({ ok: true, explanation: "Synthetic explanation from the test service." }),
    },
    traceRegistry: createTraceRegistry(), plantId: "PLANT-01",
  })({
    file: { arrayBuffer: async () => file.slice().buffer },
    operatorFields,
    operatorItemConfirmation: { itemCode, quantity, lineIndex: 0 },
    purchaseOrderReview: { reviewId: read.reviewId, reviewFingerprint: read.reviewFingerprint, confirmedSourceLine: true },
    shift: "DAY", levers: jobSheetFixture.baseline.levers, conditionsConfirmed: true,
    manualConditions: { runDate: "2026-07-14", shift: "DAY", ambientRhPct: 64, ambientTempC: 26, paperMoisturePct: 8.5 },
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  return result.jobSheet.order;
}

test("confirming the line as read records no difference", async () => {
  assert.equal((await plannedOrder({ itemCode: "SKU-TEST-42", quantity: 100 })).orderLineAsRead, undefined);
});

test("a changed item or quantity keeps what the order line was read as", async (t) => {
  for (const change of [{ itemCode: "SKU-OTHER-7", quantity: 100 }, { itemCode: "SKU-TEST-42", quantity: 999999 }]) {
    await t.test(`${change.itemCode} x ${change.quantity}`, async () => {
      const order = await plannedOrder(change);
      assert.deepEqual([order.itemCode, order.quantity], [change.itemCode, change.quantity]);
      assert.deepEqual(order.orderLineAsRead, { itemCode: "SKU-TEST-42", quantity: 100 });
    });
  }
});

test("the card prints the difference", async () => {
  const sheet = {
    ...jobSheetFixture,
    order: { ...jobSheetFixture.order, purchaseOrderLineIndex: 1, orderLineAsRead: { itemCode: "PKBX0041", quantity: 1300 } },
  };
  assert.match(pdfText(await renderJobSheetPdf(sheet)),
    /The confirmed item or quantity differs from the order line as read\. Order line 2 was read as item PKBX0041, quantity 1,300 boxes\./);
  assert.doesNotMatch(pdfText(await renderJobSheetPdf(jobSheetFixture)), /differs from the order line/);
});
