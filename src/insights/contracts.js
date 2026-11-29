// Response shapes of GET /insights/page (ADR-0016), shared by the page and the Arc summary.
import { z } from "zod";
import { DateSchema, DefectSchema, TargetUseClassSchema, TimestampSchema } from "../schemas.js";
import { AccountPlanEntrySchema } from "../state-schemas.js";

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

export const LatestPlanSchema = AccountPlanEntrySchema.safeExtend({
  status: z.enum(["draft", "approving", "approved"]),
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

export const LatestPlanSectionSchema = section(LatestPlanSchema);
export const ModelsSectionSchema = section(ModelsSchema);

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
    history: UnavailableSchema,
    softwareChecks: UnavailableSchema,
    photoAccuracy: UnavailableSchema,
    jobCard: UnavailableSchema,
    delivery: UnavailableSchema,
    planning: UnavailableSchema,
    capacity: UnavailableSchema,
  }).strict(),
}).strict();
