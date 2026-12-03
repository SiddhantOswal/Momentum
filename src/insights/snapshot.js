// The one reading of the Insights data, used by the page route and, later, the Arc summary
// (ADR-0016). Each section loads on its own, so a failed source never blanks the others.
import { demoOwnsJob, isDemoPrincipal } from "../hackathon-demo-auth.js";
import { getModelAcceptanceSummary, isModelSetAccepted } from "../model-acceptance.js";
import { DefectSchema } from "../schemas.js";
import { readTargetUse } from "../target-eligibility.js";
import { accountOwnsJob, isSessionPrincipal } from "../user-session-auth.js";
import {
  HistorySectionSchema, INSIGHTS_PAGE_VERSION, INSIGHTS_TIME_ZONE, JobCardSectionSchema, LatestPlanSectionSchema,
  ModelsSectionSchema, PhotoAccuracySectionSchema, PlanningSectionSchema, RunDatesSectionSchema, SoftwareChecksSectionSchema,
} from "./contracts.js";
import { jobCardFigures } from "./job-card-figures.js";
import { photoAccuracy, softwareChecks } from "./release-evidence.js";
import { accountJobPrefix, currentPerLot, runDates } from "./run-dates.js";
import { deliveryOf, planningRows } from "./schedule.js";

export const SECTION_TIMEOUT_MS = 10_000;
// A few revision reads at a time, so a long run-date list never opens hundreds of requests at once.
const REVISION_READS_AT_ONCE = 20;

// Every other revision state (pending, failed, superseded) has no draft a person can act on.
const PLAN_STATUS = Object.freeze({ CURRENT: "draft", APPROVING: "approving", APPROVED: "approved" });

const ready = (data) => ({ status: "ready", data });
const noPlan = () => ({ status: "empty", reason: "no_plan" });
const notConnected = () => ({ status: "unavailable", reason: "not_connected" });
const notConfigured = () => ({ status: "unavailable", reason: "not_configured" });
// en-CA writes a date as YYYY-MM-DD.
const dayIn = (timeZone, instant) => new Intl.DateTimeFormat("en-CA", {
  timeZone, year: "numeric", month: "2-digit", day: "2-digit",
}).format(instant);

/**
 * The account's plan list, shared by the sections that need it so each document is read once.
 * Sections start together under equal deadlines, so the first reader's signal serves them all.
 */
function planReader({ store, ownerSessionId }) {
  let index;
  const revisions = new Map();
  const revisionOf = (jobId, signal) => {
    signal.throwIfAborted();
    if (!revisions.has(jobId)) revisions.set(jobId, store.getRevision({ jobId, signal }));
    return revisions.get(jobId);
  };
  return {
    entries(signal) {
      index ??= store.getAccountPlans({ ownerSessionId, signal });
      return index;
    },
    /** The job's revision, or null when it is not one a person can act on. */
    async current(jobId, signal) {
      const revision = await revisionOf(jobId, signal);
      return PLAN_STATUS[revision?.status] ? revision : null;
    },
    /** The entry with its revision's status, or null when there is nothing a person can act on. */
    async visible(entry, signal) {
      const revision = await revisionOf(entry.jobId, signal);
      const status = PLAN_STATUS[revision?.status];
      if (!status || revision.lotId !== entry.lotId) return null;
      return { ...entry, status, approvedAt: status === "approved" ? revision.approvedAt : null };
    },
  };
}

// Stops at the newest visible entry, so an unreadable older revision does not hide it.
async function latestPlan(plans, signal) {
  for (const entry of await plans.entries(signal)) {
    const plan = await plans.visible(entry, signal);
    if (plan) return ready(plan);
  }
  return noPlan();
}

async function allVisible(plans, signal) {
  const entries = await plans.entries(signal);
  return (await Promise.all(entries.map((entry) => plans.visible(entry, signal)))).filter(Boolean);
}

async function planning(plans, today, signal) {
  const visible = await allVisible(plans, signal);
  return visible.length ? ready({ rows: planningRows(visible, today) }) : noPlan();
}

function models(record) {
  const targetUse = readTargetUse(record);
  if (!isModelSetAccepted(record) || !targetUse) return notConfigured();
  const summary = getModelAcceptanceSummary(record);
  return ready({
    split: summary.split,
    rows: DefectSchema.options.map((defect) => {
      const model = summary.models.find((candidate) => candidate.defect === defect);
      return { defect, r2: model.r2 ?? null, sampleCount: model.sampleCount ?? null, useClass: targetUse[defect].useClass };
    }),
  });
}

async function history(servicePorts, signal) {
  if (servicePorts?.availability?.queryMonthlyHistory !== true) return notConfigured();
  const { months } = await servicePorts.queryMonthlyHistory({ signal });
  return months.some((month) => month.lots > 0)
    ? ready({ basis: "modeled", months })
    : { status: "empty", reason: "no_history" };
}

// The account's own job sheets: asked for by the session's job ID prefix and checked again row by row.
async function plannedByRunDate(plans, { principal, servicePorts, accountQueryLimit }, signal) {
  if (servicePorts?.availability?.queryPlannedLots !== true) return notConfigured();
  const account = isSessionPrincipal(principal);
  const owns = (jobId) => (account ? accountOwnsJob(principal, jobId) : demoOwnsJob(principal, jobId));
  const read = await servicePorts.queryPlannedLots({
    jobPrefix: accountJobPrefix(principal, account ? "USER" : "HACK"), signal,
    // Only a read that starts a new query counts against the account's data requests.
    admit: () => (account ? accountQueryLimit?.take(principal) : undefined),
  });
  if (read?.ok !== true) throw Object.assign(new Error("The planned lots could not be read."), { code: read?.error?.code });
  const own = read.rows.filter((row) => owns(row.jobId));
  const revisions = [];
  for (let start = 0; start < own.length; start += REVISION_READS_AT_ONCE) {
    revisions.push(...await Promise.all(own.slice(start, start + REVISION_READS_AT_ONCE)
      .map((row) => plans.current(row.jobId, signal))));
  }
  const counted = currentPerLot(own, revisions);
  return counted.length ? ready({ days: runDates(counted) }) : noPlan();
}

// The most recently approved plan. An unreadable card is reported, never replaced by an older one.
async function jobCard(plans, { principal, servicePorts }, signal) {
  if (servicePorts?.availability?.getJobCard !== true) return notConfigured();
  const [plan] = (await allVisible(plans, signal))
    .filter(({ status, jobId }) => status === "approved" &&
      (accountOwnsJob(principal, jobId) || demoOwnsJob(principal, jobId)))
    .sort((a, b) => b.approvedAt.localeCompare(a.approvedAt));
  if (!plan) return { status: "empty", reason: "no_approved_plan" };
  const { jobId, lotId, itemCode, approvedAt } = plan;
  const figures = await jobCardFigures({ jobId, principal, signal, getJobCard: servicePorts.getJobCard });
  return ready({ jobId, lotId, itemCode, approvedAt, ...figures });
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
  lotRevisions, modelAcceptanceConfig, servicePorts, env, readEvidence, now = Date.now, sectionTimeoutMs = SECTION_TIMEOUT_MS, log = console.warn,
} = {}) {
  const store = lotRevisions?.enabled === true ? lotRevisions.store : undefined;
  if (!(isSessionPrincipal(principal) || isDemoPrincipal(principal)) || typeof store?.getAccountPlans !== "function") {
    return { ok: false, status: 503, error: { code: "SERVICE_UNAVAILABLE", message: "Insights are not available." } };
  }
  const instant = now();
  const today = dayIn(INSIGHTS_TIME_ZONE, instant);
  const options = { signal, timeoutMs: sectionTimeoutMs, log };
  const plans = planReader({ store, ownerSessionId: principal.sessionId });
  const latestRead = readSection("latestPlan", LatestPlanSectionSchema, (bounded) => latestPlan(plans, bounded), options);
  const evidence = (bounded) => ({ env, read: readEvidence, signal: bounded });
  const [latest, delivery, schedule, modelSection, historySection, cardSection, checks, photos] = await Promise.all([
    latestRead,
    // The same entry as the latest-lot cards, so the two can never name different lots.
    latestRead.then((read) => (read.status === "ready" ? ready(deliveryOf(read.data, today)) : read)),
    readSection("planning", PlanningSectionSchema, (bounded) => planning(plans, today, bounded), options),
    readSection("models", ModelsSectionSchema, async () => models(modelAcceptanceConfig), options),
    readSection("history", HistorySectionSchema, (bounded) => history(servicePorts, bounded), options),
    readSection("jobCard", JobCardSectionSchema,
      (bounded) => jobCard(plans, { principal, servicePorts }, bounded), options),
    readSection("softwareChecks", SoftwareChecksSectionSchema,
      (bounded) => softwareChecks(evidence(bounded)), options),
    readSection("photoAccuracy", PhotoAccuracySectionSchema,
      (bounded) => photoAccuracy(evidence(bounded)), options),
  ]);
  return {
    ok: true,
    version: INSIGHTS_PAGE_VERSION,
    generatedAt: new Date(instant).toISOString(),
    timeZone: INSIGHTS_TIME_ZONE,
    today,
    sections: {
      latestPlan: latest,
      models: modelSection,
      history: historySection,
      softwareChecks: checks,
      photoAccuracy: photos,
      jobCard: cardSection,
      delivery,
      planning: schedule,
      capacity: notConnected(),
    },
  };
}

/**
 * The signed-in account's planned lots by run date (ARC-FIN-INS-12). It has a route of its own,
 * so its BigQuery read never holds the page, and it stays out of the snapshot whose facts the Arc
 * summary must fit into a fixed length (ADR-0017).
 */
export async function buildRunDates({ principal, signal } = {}, {
  lotRevisions, servicePorts, accountQueryLimit, sectionTimeoutMs = SECTION_TIMEOUT_MS, log = console.warn,
} = {}) {
  const store = lotRevisions?.enabled === true ? lotRevisions.store : undefined;
  if (!(isSessionPrincipal(principal) || isDemoPrincipal(principal)) || typeof store?.getRevision !== "function") {
    return { ok: false, status: 503, error: { code: "SERVICE_UNAVAILABLE", message: "Insights are not available." } };
  }
  const plans = planReader({ store, ownerSessionId: principal.sessionId });
  const runDates = await readSection("runDates", RunDatesSectionSchema,
    (bounded) => plannedByRunDate(plans, { principal, servicePorts, accountQueryLimit }, bounded),
    { signal, timeoutMs: sectionTimeoutMs, log });
  return { ok: true, runDates };
}
