// GET /insights/attribution: what the model used for a stored plan the caller owns. The inputs
// come from the stored job, never from the request.
import { demoOwnsJob } from "../hackathon-demo-auth.js";
import { getModelAcceptanceSummary, isModelSetAccepted } from "../model-acceptance.js";
import { OrderProfileSchema, RunConditionsSchema } from "../schemas.js";
import { accountOwnsJob, isSessionPrincipal } from "../user-session-auth.js";
import { AttributionResponseSchema } from "./contracts.js";

const failure = (status, code, message, extra = {}) => ({ ok: false, status, error: { code, message }, ...extra });
// One body for a foreign and a missing job, so job IDs cannot be probed.
const notFound = () => failure(404, "NOT_FOUND", "The job sheet was not found.");
const pick = (record, schema) => Object.fromEntries(
  Object.keys(schema.shape).filter((field) => record[field] !== undefined).map((field) => [field, record[field]]),
);

async function storedPlan(jobId, { lookupStoredJobSheet, signal }) {
  const stored = await lookupStoredJobSheet({ jobId, signal });
  if (!stored.ok) {
    return stored.error?.code === "NOT_FOUND" ? notFound()
      : failure(503, "SERVICE_UNAVAILABLE", "The stored job could not be retrieved.");
  }
  const { order, conditions, recommended, savings } = stored.jobSheet;
  // The plan search reports its savings in rupees; a record saved in another currency is not explained.
  if (savings.currency !== "INR") {
    return failure(409, "CONFLICT", "This lot's record cannot be explained in its stored currency.");
  }
  return { ok: true, plan: {
    order: pick(order, OrderProfileSchema), conditions: pick(conditions, RunConditionsSchema),
    levers: recommended.levers, risk: recommended.risk,
  } };
}

export async function getAttribution({ jobId } = {}, context) {
  const { principal, signal, servicePorts, modelAcceptanceConfig } = context;
  if (!accountOwnsJob(principal, jobId) && !demoOwnsJob(principal, jobId)) return notFound();
  if (!isModelSetAccepted(modelAcceptanceConfig)) {
    return failure(503, "SERVICE_UNAVAILABLE",
      "Attribution is blocked until the current five-model set has complete version-linked acceptance evidence.",
      { modelAcceptance: getModelAcceptanceSummary(modelAcceptanceConfig) });
  }
  const result = await servicePorts.explainAttribution({
    jobId, signal,
    loadPlan: (bounded) => storedPlan(jobId, { ...context, signal: bounded }),
    // Only a request that starts a new read counts against the account's data requests.
    admit: () => (isSessionPrincipal(principal) ? context.accountQueryLimit?.take(principal) : undefined),
  });
  if (!result.ok) return result;
  return AttributionResponseSchema.parse({
    ok: true, jobId, source: "bigquery-ml", settings: "recommended", rows: result.rows,
  });
}
