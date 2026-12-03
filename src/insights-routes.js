import { validateWith, validationFailure } from "./commands/validation.js";
import { getAttribution } from "./insights/attribution.js";
import { InsightsPageResponseSchema, RunDatesResponseSchema } from "./insights/contracts.js";
import { buildInsightsSnapshot, buildRunDates } from "./insights/snapshot.js";
import { JobIdSchema } from "./schemas.js";

// The account comes from the session; no parameter may name one.
function refuseUnknownParameters(c, allowed, message) {
  const unexpected = Object.keys(c.req.query()).filter((name) => !allowed.includes(name));
  if (unexpected.length === 0) return undefined;
  return c.json(validationFailure(unexpected.map((field) => ({
    field, path: [field], code: "unrecognized_key", message,
  })), message), 400);
}

export function registerInsightsRoutes(app, { requireSupervisor, commandResponse, commandContext }) {
  app.get("/insights/page", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const refused = refuseUnknownParameters(c, [], "This route takes no query parameters.");
    if (refused) return refused;
    const context = commandContext(c);
    const result = await buildInsightsSnapshot({ principal: context.principal, signal: context.signal }, context);
    return commandResponse(c, result.ok ? InsightsPageResponseSchema.parse(result) : result);
  });

  app.get("/insights/run-dates", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const refused = refuseUnknownParameters(c, [], "This route takes no query parameters.");
    if (refused) return refused;
    const context = commandContext(c);
    const result = await buildRunDates({ principal: context.principal, signal: context.signal }, context);
    return commandResponse(c, result.ok ? RunDatesResponseSchema.parse(result) : result);
  });

  app.get("/insights/attribution", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const refused = refuseUnknownParameters(c, ["jobId"], "This route takes only jobId.");
    if (refused) return refused;
    const jobId = validateWith(JobIdSchema, c.req.query("jobId"), "Job ID failed validation.");
    if (!jobId.ok) return c.json(jobId.failure, 400);
    const result = await getAttribution({ jobId: jobId.data }, commandContext(c));
    const wait = result.error?.retryAfterSeconds;
    if (wait !== undefined) c.header("Retry-After", String(wait));
    return commandResponse(c, result);
  });
}
