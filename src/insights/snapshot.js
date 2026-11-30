// The one reading of the Insights data, used by the page route and, later, the Arc summary
// (ADR-0016). Each section loads on its own, so a failed source never blanks the others.
import { isDemoPrincipal } from "../hackathon-demo-auth.js";
import { getModelAcceptanceSummary, isModelSetAccepted } from "../model-acceptance.js";
import { DefectSchema } from "../schemas.js";
import { readTargetUse } from "../target-eligibility.js";
import { isSessionPrincipal } from "../user-session-auth.js";
import { INSIGHTS_PAGE_VERSION, INSIGHTS_TIME_ZONE, LatestPlanSectionSchema, ModelsSectionSchema } from "./contracts.js";

export const SECTION_TIMEOUT_MS = 10_000;

// Every other revision state (pending, failed, superseded) has no draft a person can act on.
const PLAN_STATUS = Object.freeze({ CURRENT: "draft", APPROVING: "approving", APPROVED: "approved" });

const ready = (data) => ({ status: "ready", data });
const notConnected = () => ({ status: "unavailable", reason: "not_connected" });
// en-CA writes a date as YYYY-MM-DD.
const dayIn = (timeZone, instant) => new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
}).format(instant);

async function latestPlan({ store, ownerSessionId, signal }) {
  const entries = await store.getAccountPlans({ ownerSessionId, signal });
  for (const entry of entries) {
    signal.throwIfAborted();
    const revision = await store.getRevision({ jobId: entry.jobId, signal });
    const status = PLAN_STATUS[revision?.status];
    if (!status || revision.lotId !== entry.lotId) continue;
    return ready({ ...entry, status, approvedAt: status === "approved" ? revision.approvedAt : null });
  }
  return { status: "empty", reason: "no_plan" };
}

function models(record) {
  const targetUse = readTargetUse(record);
  if (!isModelSetAccepted(record) || !targetUse) return { status: "unavailable", reason: "not_configured" };
  const summary = getModelAcceptanceSummary(record);
  return ready({
    split: summary.split,
    rows: DefectSchema.options.map((defect) => {
      const model = summary.models.find((candidate) => candidate.defect === defect);
      return { defect, r2: model.r2 ?? null, sampleCount: model.sampleCount ?? null, useClass: targetUse[defect].useClass };
    }),
  });
}

async function readSection(name, schema, load, { signal, timeoutMs, log }) {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(Object.assign(new Error("The section timed out."), { code: "SECTION_TIMEOUT" })), timeoutMs);
  const bounded = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal;
  try {
    // Raced as well as passed on: a source that ignores the signal must not hold the page.
    const expired = new Promise((_resolve, reject) => {
      bounded.addEventListener("abort", () => reject(bounded.reason), { once: true });
    });
    return schema.parse(await Promise.race([expired, load(bounded)]));
  } catch (error) {
    if (signal?.aborted) throw error;
    // The code only: a message can quote the stored record.
    log(JSON.stringify({ event: "momentum_insights_section_failed", section: name, code: error?.code ?? "UNEXPECTED_ERROR" }));
    return { status: "unavailable", reason: "source_failed" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The signed-in account's Insights data. Refuses with 503 only when nothing scoped to
 * the caller can be read; after that a failed source is reported in its own section.
 */
export async function buildInsightsSnapshot({ principal, signal } = {}, {
  lotRevisions, modelAcceptanceConfig, now = Date.now, sectionTimeoutMs = SECTION_TIMEOUT_MS, log = console.warn,
} = {}) {
  const store = lotRevisions?.enabled === true ? lotRevisions.store : undefined;
  if (!(isSessionPrincipal(principal) || isDemoPrincipal(principal)) || typeof store?.getAccountPlans !== "function") {
    return { ok: false, status: 503, error: { code: "SERVICE_UNAVAILABLE", message: "Insights are not available." } };
  }
  const instant = now();
  const options = { signal, timeoutMs: sectionTimeoutMs, log };
  const [latest, modelSection] = await Promise.all([
    readSection("latestPlan", LatestPlanSectionSchema,
      (bounded) => latestPlan({ store, ownerSessionId: principal.sessionId, signal: bounded }), options),
    readSection("models", ModelsSectionSchema, async () => models(modelAcceptanceConfig), options),
  ]);
  return {
    ok: true,
    version: INSIGHTS_PAGE_VERSION,
    generatedAt: new Date(instant).toISOString(),
    timeZone: INSIGHTS_TIME_ZONE,
    today: dayIn(INSIGHTS_TIME_ZONE, instant),
    sections: {
      latestPlan: latest,
      models: modelSection,
      history: notConnected(),
      softwareChecks: notConnected(),
      photoAccuracy: notConnected(),
      jobCard: notConnected(),
      delivery: notConnected(),
      planning: notConnected(),
      capacity: notConnected(),
    },
  };
}
