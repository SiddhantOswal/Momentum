// The approved job card (INS-07): page count and size of the caller's stored PDF.
import assert from "node:assert/strict";
import test from "node:test";
import PDFDocument from "pdfkit";
import modelAcceptanceConfig from "../config/model-acceptance.json" with { type: "json" };
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { createJobCardService } from "../src/google-cloud/job-card-service.js";
import { InsightsPageResponseSchema } from "../src/insights/contracts.js";
import { pdfPageCount } from "../src/insights/job-card-figures.js";
import { buildInsightsSnapshot } from "../src/insights/snapshot.js";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { createServicePorts } from "../src/service-ports.js";
import { createUserSessionAuth } from "../src/user-session-auth.js";
import { planFields } from "./fixtures/account-plan.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { READ_FAILURE_CACHE_MS } from "../src/shared-read.js";

const projectId = "prepagent-hack";
const auth = createUserSessionAuth({ projectId, auth: {
  verifyIdToken: async () => assert.fail("Expected a session cookie."),
  createSessionCookie: async () => assert.fail("Expected an existing session."),
  verifySessionCookie: async (uid) => ({
    uid, exp: Math.floor(Date.now() / 1000) + 3600, aud: projectId, email: `${uid}@university.edu.sg`,
    email_verified: true, firebase: { sign_in_provider: "google.com" },
  }),
} });
const first = (await auth.authenticate("first")).principal;
const second = (await auth.authenticate("second")).principal;

function pdfWithPages(pages) {
  const doc = new PDFDocument({ compress: false });
  const chunks = [];
  const done = new Promise((resolve) => {
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
  });
  for (let page = 1; page < pages; page += 1) doc.addPage();
  doc.end();
  return done;
}

function setup({ cardPorts } = {}) {
  const clock = { now: Date.UTC(2026, 10, 30) };
  const store = createFirestoreLotStore({
    projectId, fetchImpl: fakeFirestore().fetchImpl, tokenProvider: async () => "token", now: () => clock.now,
  });
  const cards = new Map();
  const asked = [];
  const servicePorts = createServicePorts(cardPorts ?? { getJobCard: async (request) => {
    asked.push(request);
    return cards.get(request.jobId) ?? { ok: false, error: { code: "SERVICE_UNAVAILABLE" } };
  } });
  async function plan(principal, n) {
    const { sessionId } = principal;
    const lotId = `LOT-USER-${sessionId}-${String(n).padStart(12, "0")}`;
    const jobId = `JOB-USER-${sessionId}-${String(n).padStart(40, "0")}`;
    clock.now += 60_000;
    await store.registerPending({ lotId, ownerSessionId: sessionId, jobId, requestFingerprint: "e".repeat(64), conditions: [] });
    await store.makeCurrent({ lotId, jobId, revisionFingerprint: "c".repeat(64), plan: planFields() });
    return { lotId, jobId };
  }
  async function approve({ jobId }) {
    clock.now += 60_000;
    await store.beginApproval({ jobId, revisionFingerprint: "c".repeat(64) });
    await store.finishApproval({ jobId, approved: true });
    return new Date(clock.now).toISOString();
  }
  const logged = [];
  async function card(principal = first, { reader = store, ports = servicePorts } = {}) {
    const result = await buildInsightsSnapshot({ principal }, {
      lotRevisions: { enabled: true, store: reader }, modelAcceptanceConfig, servicePorts: ports,
      log: (line) => logged.push(JSON.parse(line)),
    });
    return InsightsPageResponseSchema.parse(result).sections.jobCard;
  }
  return { store, cards, asked, servicePorts, plan, approve, card, logged };
}

const stored = async (pages) => ({ ok: true, contentType: "application/pdf", bytes: new Uint8Array(await pdfWithPages(pages)) });

test("the page count matches documents of a known length and the job-card renderer", async () => {
  for (const pages of [1, 2, 11]) assert.equal(pdfPageCount(await pdfWithPages(pages)), pages);
  const short = await renderJobSheetPdf(jobSheetFixture);
  const long = await renderJobSheetPdf({ ...jobSheetFixture, explanation: "Checked wording. ".repeat(1200) });
  for (const pdf of [short, long]) {
    // PDFKit writes one media box per page.
    assert.equal(pdfPageCount(pdf), pdf.toString("latin1").match(/\/MediaBox/g).length);
  }
  assert.ok(pdfPageCount(long) > pdfPageCount(short));
});

test("a file whose pages cannot be counted has no page count", async () => {
  const pdf = (await pdfWithPages(2)).toString("latin1");
  for (const broken of ["%PDF-1.7\n%%EOF", pdf.replace("/Count 2", "/Count 3")]) {
    assert.equal(pdfPageCount(Buffer.from(broken, "latin1")), undefined);
  }
});

test("the latest approval is read through getJobCard once, with the stored file's figures", async () => {
  const context = setup();
  const older = await context.plan(first, 1);
  const newer = await context.plan(first, 2);
  context.cards.set(older.jobId, await stored(3));
  context.cards.set(newer.jobId, await stored(1));
  assert.deepEqual(await context.card(), { status: "empty", reason: "no_approved_plan" });
  await context.approve(newer);
  // The older plan is approved last, so it is the latest approved card.
  const approvedAt = await context.approve(older);
  const expected = { status: "ready", data: {
    ...older, itemCode: planFields().itemCode, approvedAt, bytes: context.cards.get(older.jobId).bytes.byteLength, pages: 3,
  } };
  assert.deepEqual(await context.card(), expected);
  assert.deepEqual(await context.card(), expected);
  assert.equal(context.asked.length, 1);
  assert.equal(context.asked[0].supervisorPrincipal, first);
  assert.deepEqual([context.asked[0].lang, context.asked[0].currency], ["en", "INR"]);
});

test("another account sees no card, even one already cached or wrongly listed for it", async () => {
  const context = setup();
  const planned = await context.plan(first, 1);
  context.cards.set(planned.jobId, await stored(1));
  await context.approve(planned);
  assert.equal((await context.card()).status, "ready");
  assert.deepEqual(await context.card(second), { status: "empty", reason: "no_approved_plan" });
  const [entry] = await context.store.getAccountPlans({ ownerSessionId: first.sessionId });
  const reader = { ...context.store, getAccountPlans: async () => [entry] };
  assert.deepEqual(await context.card(second, { reader }), { status: "empty", reason: "no_approved_plan" });
  assert.equal(context.asked.length, 1);
});

test("an unreadable newest card is unavailable, not replaced by an older one, and is read again after a short time", async (t) => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const context = setup();
  const older = await context.plan(first, 1);
  const newer = await context.plan(first, 2);
  context.cards.set(older.jobId, await stored(1));
  await context.approve(older);
  await context.approve(newer);
  const unavailable = { status: "unavailable", reason: "source_failed" };
  assert.deepEqual(await context.card(), unavailable);
  context.cards.set(newer.jobId, { ok: true, bytes: Buffer.from("%PDF-1.7\n%%EOF") });
  assert.deepEqual(await context.card(), unavailable);
  assert.equal(context.asked.length, 1, "not read again at once");
  clock += READ_FAILURE_CACHE_MS;
  assert.deepEqual(await context.card(), unavailable);
  assert.deepEqual(context.logged.map((line) => line.code), ["SERVICE_UNAVAILABLE", "SERVICE_UNAVAILABLE", "JOB_CARD_PAGES_UNREADABLE"]);
  context.cards.set(newer.jobId, await stored(2));
  clock += READ_FAILURE_CACHE_MS;
  assert.equal((await context.card()).data.pages, 2);
});

test("without a card store the section is not configured", async () => {
  const context = setup({ cardPorts: {} });
  assert.deepEqual(await context.card(), { status: "unavailable", reason: "not_configured" });
});

test("the real card service gives a Google account its own approved file", async () => {
  const context = setup();
  const planned = await context.plan(first, 1);
  await context.approve(planned);
  const bytes = await renderJobSheetPdf(jobSheetFixture);
  const record = {
    ...jobSheetFixture, jobId: planned.jobId, order: { ...jobSheetFixture.order, orderId: "TEST-PO-1" },
    createdAt: "2026-11-30T00:00:00.000Z", plantId: "PLANT-01", evidence: [],
    savings: { kg: 0, amount: 0, currency: "INR" }, status: "APPROVED", approvedAt: "2026-11-30T00:02:00.000Z",
    cardUri: "gs://prepagent-hack-data/jobcards/card.pdf",
  };
  record.approvalAudit = {
    jobId: record.jobId, actorUid: "first", action: "APPROVE", previousStatus: "DRAFT", newStatus: "APPROVED",
    decidedAt: record.approvedAt, cardUri: record.cardUri,
    correlationId: "8c1f4d2e-6a7b-4c3d-9e0f-1a2b3c4d5e6f", decisionId: "1c1f4d2e-6a7b-4c3d-9e0f-1a2b3c4d5e6f",
  };
  // Built as the configured ports build it, with the approval audit required.
  const service = createJobCardService({
    bucket: "prepagent-hack-data", renderPdf: renderJobSheetPdf, requireApprovalAudit: true,
    repository: { get: async () => record, approve: async () => assert.fail("Insights never approves.") },
    storage: {
      upload: async () => assert.fail("Insights never writes."), delete: async () => assert.fail("Insights never deletes."),
      download: async ({ name }) => ({ name, contentType: "application/pdf", bytes: new Uint8Array(bytes) }),
    },
  });
  const ports = createServicePorts({ getJobCard: service.getJobCard });
  const section = await context.card(first, { ports });
  assert.equal(section.status, "ready", JSON.stringify([section, context.logged]));
  assert.deepEqual([section.data.bytes, section.data.pages], [bytes.byteLength, pdfPageCount(bytes)]);
});
