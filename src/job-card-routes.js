import { approveJob } from "./commands/approve-job.js";
import { getCard } from "./commands/get-card.js";

export function registerJobCardRoutes(app, { requireSupervisor, commandResponse, commandContext }) {
  app.post("/jobs/:id/approve", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    return commandResponse(c, await approveJob({
      jobId: c.req.param("id"),
      lang: c.req.query("lang"),
      currency: c.req.query("currency"),
      // Read only by the approve guard; with the guard off the body stays ignored, as before.
      body: await c.req.json().catch(() => undefined),
    }, commandContext(c)));
  });

  app.get("/jobs/:id/card.pdf", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const result = await getCard({
      jobId: c.req.param("id"),
      lang: c.req.query("lang"),
      currency: c.req.query("currency"),
    }, commandContext(c));
    if (result.ok && result.bytes instanceof Uint8Array) {
      return c.body(result.bytes, 200, {
        "Content-Type": result.contentType,
        "Content-Disposition": `inline; filename="${result.filename}"`,
        "Cache-Control": "private, no-store",
      });
    }
    return commandResponse(c, result);
  });
}
