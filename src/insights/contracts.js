// Response shapes of GET /insights/page (ADR-0016), shared by the page and the Arc summary.
import { z } from "zod";
import { CurrencySchema, DateSchema, DefectSchema, TargetUseClassSchema, TimestampSchema } from "../schemas.js";
import { AccountPlanEntrySchema, DueDateSourceSchema } from "../state-schemas.js";

export const INSIGHTS_PAGE_VERSION = "insights-page-v1";
export const INSIGHTS_TIME_ZONE = "Asia/Kolkata";

const EmptySchema = z.object({
  status: z.literal("empty"),
  reason: z.enum(["no_plan", "no_approved_plan", "no_history", "no_hours_entered"]),
}).strict();
const UnavailableSchema = z.object({
  status: z.literal("unavailable"),
  reason: z.enum(["source_failed", "not_configured", "not_connected"]),
}).strict();
const section = (data) => z.discriminatedUnion("status", [
  z.object({ status: z.literal("ready"), data }).strict(), EmptySchema, UnavailableSchema,
]);

const PlanStatusSchema = z.enum(["draft", "approving", "approved"]);

export const LatestPlanSchema = AccountPlanEntrySchema.safeExtend({
  status: PlanStatusSchema,
  approvedAt: TimestampSchema.nullable(),
});

export const ModelsSchema = z.object({
  split: z.string().nullable(),
  rows: z.array(z.object({
    defect: DefectSchema,
    r2: z.number().finite().nullable(),
    sampleCount: z.number().int().nonnegative().nullable(),
    useClass: TargetUseClassSchema,
  }).strict()).length(5),
}).strict();

const { shape: entry } = AccountPlanEntrySchema;
const scheduledPlan = {
  dueDate: entry.dueDate,
  dueDateSource: DueDateSourceSchema,
  daysRemaining: z.number().int().nullable(),
  late: z.boolean().nullable(),
  lotId: entry.lotId,
  jobId: entry.jobId,
  itemCode: entry.itemCode,
  plannedAt: entry.plannedAt,
  status: PlanStatusSchema,
};

export const DeliverySchema = z.object({
  ...scheduledPlan,
  approvedAt: TimestampSchema.nullable(),
  dispatch: z.object({ status: z.literal("not_connected") }).strict(),
}).strict();

export const PlanningSchema = z.object({
  rows: z.array(z.object({ ...scheduledPlan, quantity: entry.quantity }).strict()).min(1).max(20),
}).strict();

const count = z.number().int().nonnegative();
const MainDefectSchema = z.object({ lots: count, sharePct: z.number().min(0).max(100).nullable() }).strict();

export const HistorySchema = z.object({
  basis: z.literal("modeled"),
  months: z.array(z.object({
    month: z.string().regex(/^\d{4}-\d{2}$/),
    lots: count,
    boxes: count,
    mainDefect: z.object(Object.fromEntries(DefectSchema.options.map((defect) => [defect, MainDefectSchema]))).strict(),
  }).strict()).length(7),
}).strict();

const scrapKg = z.number().finite().nonnegative();
// Per run date the operator entered, newest first: stored predicted scrap for the entered setup and
// for Momentum's. A date whose lots carry more than one currency has no amount.
export const RunDatesSchema = z.object({
  days: z.array(z.object({
    runDate: DateSchema,
    lots: z.number().int().positive(),
    boxes: z.number().int().positive(),
    enteredScrapKg: scrapKg,
    momentumScrapKg: scrapKg,
    savings: z.object({
      kg: z.number().finite(),
      amount: z.number().finite().nullable(),
      currency: CurrencySchema.nullable(),
    }).strict().refine((savings) => (savings.amount === null) === (savings.currency === null)),
  }).strict()).min(1).max(62)
    .refine((days) => days.every((day, index) => index === 0 || days[index - 1].runDate > day.runDate)),
}).strict();

export const JobCardSchema = z.object({
  jobId: AccountPlanEntrySchema.shape.jobId,
  lotId: AccountPlanEntrySchema.shape.lotId,
  itemCode: AccountPlanEntrySchema.shape.itemCode,
  approvedAt: TimestampSchema,
  bytes: z.number().int().positive(),
  pages: z.number().int().positive(),
}).strict();

export const RELEASE_SUITE_IDS = Object.freeze(["unit", "evals_offline", "browser", "web_build"]);

const commit = z.string().regex(/^[0-9a-f]{40}$/);
const suiteResult = {
  id: z.enum(RELEASE_SUITE_IDS),
  status: z.enum(["passed", "failed", "not_run"]),
  total: count.nullable(),
  passed: count.nullable(),
  failed: count.nullable(),
  skipped: count.nullable(),
};
// A build has no tests to count, and a suite that did not run has no result to count.
const countsAgree = ({ id, status, total, passed, failed, skipped }) => {
  const counts = [total, passed, failed, skipped];
  if (id === "web_build" || status === "not_run") return counts.every((value) => value === null);
  return counts.every((value) => value !== null) && total === passed + failed + skipped &&
    (status !== "passed" || failed === 0);
};
const suiteList = (shape) => z.array(z.object(shape).strict().refine(countsAgree))
  .length(RELEASE_SUITE_IDS.length)
  .refine((suites) => new Set(suites.map(({ id }) => id)).size === suites.length);

/** config/release-checks.json after a run (ADR-0019). */
export const ReleaseChecksFileSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.literal("recorded"),
  testedCommit: commit,
  testedAt: TimestampSchema,
  tool: z.string().min(1),
  nodeVersion: z.string().min(1),
  suites: suiteList({ ...suiteResult, command: z.string().min(1), durationMs: count.nullable() }),
}).strict();

const photoCounts = {
  total: z.literal(10),
  matched: count,
  mismatched: count,
  failed: count,
};
const addsUp = ({ total, matched, mismatched, failed }) => matched + mismatched + failed === total;

/** config/photo-accuracy.json after a run (ADR-0019). */
export const PhotoAccuracyFileSchema = z.object({
  schemaVersion: z.literal(1),
  status: z.literal("recorded"),
  testedCommit: commit,
  ranAt: TimestampSchema,
  tool: z.string().min(1),
  productPath: z.literal("POST /evidence/classify-photo"),
  registryVersion: z.string().min(1),
  model: z.string().min(1),
  settingsVersion: z.string().min(1),
  promptVersion: z.string().min(1),
  ...photoCounts,
  results: z.array(z.object({
    photoId: z.string().min(1),
    photoSha256: z.string().regex(/^[0-9a-f]{64}$/),
    outcome: z.enum(["matched", "mismatched", "failed"]),
    errorCode: z.string().nullable(),
  }).strict()).length(10),
}).strict().refine((file) => addsUp(file) && ["matched", "mismatched", "failed"]
  .every((outcome) => file.results.filter((result) => result.outcome === outcome).length === file[outcome]));

export const SoftwareChecksSchema = z.object({
  testedCommit: commit,
  testedAt: TimestampSchema,
  suites: suiteList(suiteResult),
}).strict();

export const PhotoAccuracySchema = z.object({
  testedCommit: commit,
  ranAt: TimestampSchema,
  model: z.string().min(1),
  ...photoCounts,
}).strict().refine(addsUp);

export const SoftwareChecksSectionSchema = section(SoftwareChecksSchema);
export const PhotoAccuracySectionSchema = section(PhotoAccuracySchema);
export const JobCardSectionSchema = section(JobCardSchema);
export const HistorySectionSchema = section(HistorySchema);
export const LatestPlanSectionSchema = section(LatestPlanSchema);
export const DeliverySectionSchema = section(DeliverySchema);
export const PlanningSectionSchema = section(PlanningSchema);
export const RunDatesSectionSchema = section(RunDatesSchema);
export const ModelsSectionSchema = section(ModelsSchema);

export const AttributionResponseSchema = z.object({
  ok: z.literal(true),
  jobId: z.string().min(1),
  source: z.literal("bigquery-ml"),
  settings: z.literal("recommended"),
  rows: z.array(z.object({
    defect: DefectSchema,
    predictedPct: z.number().finite(),
    typicalPct: z.number().finite(),
    driverRank: z.number().int().min(1).max(3),
    driver: z.string().min(1),
    attributionPts: z.number().finite(),
    lowConfidence: z.boolean(),
  }).strict()).min(1).max(15),
}).strict();

export const InsightsPageResponseSchema = z.object({
  ok: z.literal(true),
  version: z.literal(INSIGHTS_PAGE_VERSION),
  generatedAt: TimestampSchema,
  timeZone: z.literal(INSIGHTS_TIME_ZONE),
  today: DateSchema,
  sections: z.object({
    latestPlan: LatestPlanSectionSchema,
    models: ModelsSectionSchema,
    // Not built yet. Each gains its data shape with the ticket that connects it.
    history: HistorySectionSchema,
    softwareChecks: SoftwareChecksSectionSchema,
    photoAccuracy: PhotoAccuracySectionSchema,
    jobCard: JobCardSectionSchema,
    delivery: DeliverySectionSchema,
    planning: PlanningSectionSchema,
    capacity: UnavailableSchema,
  }).strict(),
}).strict();

/** GET /insights/run-dates (ARC-FIN-INS-12). */
export const RunDatesResponseSchema = z.object({
  ok: z.literal(true),
  runDates: RunDatesSectionSchema,
}).strict();
