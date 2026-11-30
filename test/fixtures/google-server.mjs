// Runs index.mjs with Google sign-in over test doubles: Firebase accepts any cookie as that
// user's session, and every service port answers without a cloud call.
import { registerHooks } from "node:module";

const PROJECT_ID = "prepagent-hack";
const module = (source) => `data:text/javascript,${encodeURIComponent(source)}`;

const firebaseAuth = module(`
  const claims = (uid) => ({ uid, aud: "${PROJECT_ID}", email: uid + "@university.edu.sg", email_verified: true,
    auth_time: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, firebase: { sign_in_provider: "google.com" } });
  export const getAuth = () => ({
    verifyIdToken: async (token) => claims(token.split(".")[0]),
    createSessionCookie: async (token) => token.split(".")[0],
    verifySessionCookie: async (cookie) => claims(cookie),
  });
`);
const firebaseApp = module(`
  export const applicationDefault = () => ({});
  export const getApps = () => [];
  export const initializeApp = () => ({});
`);

const idempotency = new URL("../../src/job-idempotency.js", import.meta.url).href;
const realPorts = new URL("../../src/service-ports.js", import.meta.url).href;
const jobSheet = new URL("./job-sheet.js", import.meta.url).href;
const lots = new URL("./arc-lot-flow.js", import.meta.url).href;
const fakePorts = module(`
  import { createServicePorts } from "${realPorts}";
  import { InMemoryIdempotencyStore } from "${idempotency}";
  import { jobSheetFixture } from "${jobSheet}";
  import { lotBackend } from "${lots}";
  export * from "${realPorts}";
  const ok = (name) => async () => ({ ok: true, port: name });
  const adapters = Object.fromEntries(["getApprovedPhotos", "classifyApprovedPhoto", "currentConditions",
    "findSimilarRuns", "findSeenBefore", "getImpactSummary", "queryMetric", "saveFeedback"].map((name) => [name, ok(name)]));
  adapters.getApprovedPhotoImage = async () => ({ ok: true, contentType: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) });
  adapters.diagnoseDefectPhoto = async () => ({ ok: true, recognised: true, diagnosis: { label: "WARP", severity: "LOW" } });
  adapters.findSimilarRuns = async () => ({ ok: true, runId: "8c1f4d2e-6a7b-4c3d-9e0f-1a2b3c4d5e6f", evidence: [] });
  adapters.getStoredJobSheet = async ({ jobId }) => ({ ...jobSheetFixture, jobId,
    order: { ...jobSheetFixture.order, orderId: "TEST-PO-1" }, createdAt: "2026-11-30T00:00:00.000Z", plantId: "PLANT-01",
    evidence: [], savings: { kg: 0, amount: 0, currency: "INR" }, status: "DRAFT", approvedAt: null, cardUri: null });
  adapters.extractOrderForReview = async () => { throw new Error("A refused file reached extraction."); };
  adapters.weatherProvider = async () => ({ ok: true, ambientRhPct: 60, ambientTempC: 25, observedAt: "2026-11-30T06:00:00.000Z" });
  adapters.jobIdempotency = { durableRequested: true, store: new InMemoryIdempotencyStore({ leaseMs: 30000 }) };
  adapters.lotRevisions = { enabled: true, enforceGuard: true, store: lotBackend().lotStore };
  export const servicePorts = createServicePorts(adapters);
`);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const redirect = specifier === "firebase-admin/auth" ? firebaseAuth
      : specifier === "firebase-admin/app" ? firebaseApp
        : specifier.endsWith("/service-ports.js") && context.parentURL?.endsWith("/index.mjs") ? fakePorts : undefined;
    return redirect ? { url: redirect, shortCircuit: true } : nextResolve(specifier, context);
  },
});

await import("../../index.mjs");
