import { buildInsightsSnapshot } from "../../insights/snapshot.js";
import { summaryFacts } from "../../insights/summary-facts.js";
import { noArgs } from "./policy.js";

/** Reads the same snapshot as the Insights page and returns its facts. It writes nothing. */
export const summarizeInsightsTool = {
  name: "summarize_insights",
  description: "Read the Insights page figures for the page summary.",
  schema: () => noArgs,
  codeOnly: true,
  execute: async (_args, { principal, deps }) => {
    const snapshot = await buildInsightsSnapshot({ principal, signal: deps.signal }, deps);
    return snapshot.ok ? { ok: true, facts: summaryFacts(snapshot) } : snapshot;
  },
};
