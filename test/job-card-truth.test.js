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

test("Chinese text on an English card uses the bundled font instead of blocking the card", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.order.paperSupplier = "\u4e2d\u6587\u3002";
  const pdf = await renderJobSheetPdf(sheet);
  assert.match(pdf.toString("latin1"), /NotoSansSC/);
});

test("symbols with a plain form are written in it, with no warning", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.explanation = "Cost \u20b9360 for a non\u2011stick roll at 165\u202f\u00b0C.";
  const text = pdfText(await renderJobSheetPdf(sheet));
  assert.match(text, /Cost INR 360 for a non-stick roll at 165 °C\./);
  assert.doesNotMatch(text, /could not print/);
});

test("a card says when a character could not be printed", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.order.paperSupplier = "\u0141-Mill";
  const text = pdfText(await renderJobSheetPdf(sheet));
  assert.match(text, /\?-Mill/);
  assert.match(text, /A question mark stands for a character this card could not print\./);
  assert.doesNotMatch(pdfText(await renderJobSheetPdf(jobSheetFixture)), /could not print/);
});

test("a raised or circled number is not flattened into a different number", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.explanation = "Output of 10\u2074 boxes at step \u2460.";
  const text = pdfText(await renderJobSheetPdf(sheet));
  assert.match(text, /Output of 10\? boxes at step \?\./);
  assert.match(text, /could not print/);
});

test("an ideograph outside the bundled font is reported, not left blank", async () => {
  const sheet = structuredClone(jobSheetFixture);
  sheet.order.paperSupplier = "SUP-\u{20000}";
  const text = pdfText(await renderJobSheetPdf(sheet));
  assert.match(text, /SUP-\?/);
  assert.match(text, /could not print/);
});
