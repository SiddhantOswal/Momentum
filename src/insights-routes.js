import { validationFailure } from "./commands/validation.js";
import { InsightsPageResponseSchema } from "./insights/contracts.js";
import { buildInsightsSnapshot } from "./insights/snapshot.js";

export function registerInsightsRoutes(app, { requireSupervisor, commandResponse, commandContext }) {
  app.get("/insights/page", async (c) => {
    c.header("Cache-Control", "private, no-store");
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    // The account comes from the session; no parameter may name one.
    const unexpected = Object.keys(c.req.query());
    if (unexpected.length > 0) {
      return c.json(validationFailure(unexpected.map((field) => ({
        field, path: [field], code: "unrecognized_key", message: "This route takes no query parameters.",
      })), "This route takes no query parameters."), 400);
    }
    const context = commandContext(c);
    const result = await buildInsightsSnapshot({ principal: context.principal, signal: context.signal }, context);
    return commandResponse(c, result.ok ? InsightsPageResponseSchema.parse(result) : result);
  });
}
