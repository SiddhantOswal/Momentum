// Response shapes of GET /insights/page (ADR-0016), shared by the page and the Arc summary.
import { z } from "zod";
import { DateSchema, DefectSchema, TargetUseClassSchema, TimestampSchema } from "../schemas.js";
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

export const JobCardSchema = z.object({
  jobId: AccountPlanEntrySchema.shape.jobId,
  lotId: AccountPlanEntrySchema.shape.lotId,
  itemCode: AccountPlanEntrySchema.shape.itemCode,
  approvedAt: TimestampSchema,
  bytes: z.number().int().positive(),
  pages: z.number().int().positive(),
}).strict();

export const JobCardSectionSchema = section(JobCardSchema);
export const HistorySectionSchema = section(HistorySchema);
export const LatestPlanSectionSchema = section(LatestPlanSchema);
export const DeliverySectionSchema = section(DeliverySchema);
export const PlanningSectionSchema = section(PlanningSchema);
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
    softwareChecks: UnavailableSchema,
    photoAccuracy: UnavailableSchema,
    jobCard: JobCardSectionSchema,
    delivery: DeliverySectionSchema,
    planning: PlanningSectionSchema,
    capacity: UnavailableSchema,
  }).strict(),
}).strict();
