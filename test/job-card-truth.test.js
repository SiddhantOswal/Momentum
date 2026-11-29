// The job card states only what happened, in the product's own words and units.
import assert from "node:assert/strict";
import test from "node:test";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { readPurchaseOrderUpload } from "../src/commands/purchase-order-upload.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { pdfText } from "./helpers/pdf-text.js";

const evidence = [{ lotId: "LOT-001629", orderId: "PO-2505-01629", runDate: "2025-05-15", primaryDefect: "DELAM", levers: jobSheetFixture.baseline.levers }];
const approved = { ...jobSheetFixture, status: "APPROVED" };

test("stages are not called an approved prototype order", async () => {
  const text = pdfText(await renderJobSheetPdf(jobSheetFixture));
  assert.match(text, /Manufacturing stages/);
  assert.doesNotMatch(text, /prototype|demo/i);
});

test("past lots are named as modeled history", async () => {
  const text = pdfText(await renderJobSheetPdf({ ...jobSheetFixture, evidence }));
  assert.match(text, /Similar lots from modeled history, not measured production/);
  assert.doesNotMatch(text, /Historical evidence supplied/);
});

test("units match the product", async () => {
  const text = pdfText(await renderJobSheetPdf(jobSheetFixture));
  assert.match(text, /temperature: 28 °C/);
  assert.match(text, /roll temperature: 165 °C/);
  assert.match(text, /viscosity: \d+ s;/);
  assert.match(text, /print speed: \d+ sheets\/min/);
  assert.doesNotMatch(text, /\d (sec|spm|hours)\b|\d C\b/);
});

test("an approved card states when approval was recorded, and a draft does not", async () => {
  const text = pdfText(await renderJobSheetPdf(approved, { approvedAt: "2026-11-29T07:35:52.443Z" }));
  assert.match(text, /Approval recorded: 2026-11-29 07:35 UTC/);
  assert.doesNotMatch(pdfText(await renderJobSheetPdf(jobSheetFixture)), /Approval recorded/);
});

test("a character without a bundled font is written in plain form instead of blocking the card", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.order.paperSupplier = "SUP-D → B";
  sheet.explanation = "Warp falls by about ≈2 points − within range ≤ 3.";
  const text = pdfText(await renderJobSheetPdf(sheet));
  assert.match(text, /SUP-D -> B/);
  assert.match(text, /about ~2 points - within range <= 3/);
});

test("a refused upload says what is accepted without calling the product a prototype", async () => {
  const bytes = new TextEncoder().encode("%PDF-1.7 other");
  const result = await readPurchaseOrderUpload(new File([bytes], "other.pdf", { type: "application/pdf" }), {
    invalidMessage: "x", executionMode: "live-service", purchaseOrderPolicy: { syntheticOnly: true },
  });
  assert.equal(result.error.message, "Only the approved sample orders can be read.");
});
