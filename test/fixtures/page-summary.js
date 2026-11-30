import modelAcceptanceConfig from "../../config/model-acceptance.json" with { type: "json" };
import { planFields } from "./account-plan.js";

// One account plan as the lot store returns it, with figures no other fixture value repeats.
export const planEntry = (principal, overrides = {}) => ({
  lotId: `LOT-HACK-${principal.sessionId}-${"1".repeat(12)}`,
  jobId: `JOB-HACK-${principal.sessionId}-${"2".repeat(40)}`,
  revisionNumber: 1,
  plannedAt: "2026-11-29T04:00:00.000Z",
  ...planFields({
    orderId: "PO-SECRET-4471", itemCode: "PKBX0041", quantity: 5000,
    dueDate: "2026-12-09", dueDateSource: "order_review",
    baseline: settings(12.34, 456.78, 23456.7), recommended: settings(10.11, 321.5, 19000),
    changes: [{ lever: "rollTempC", from: 160, to: 165 }, { lever: "gumApplication", from: "LOW", to: "MED" }],
    savings: { kg: 135.28, amount: 4456.7, currency: "INR" },
    ...overrides,
  }),
});

function settings(scrapPct, scrapKg, scrapCost) {
  return {
    levers: planFields().baseline.levers,
    risk: { scrapPct, scrapKg, scrapCost, currency: "INR", primaryDefect: "WARP" },
  };
}

/** The snapshot's sources over fixed records, in the shape the turn runner's deps carry them. */
export function summaryDeps(entries, { status = "CURRENT" } = {}) {
  return {
    modelAcceptanceConfig,
    now: () => Date.parse("2026-11-30T06:30:00Z"),
    log: () => {},
    lotRevisions: {
      enabled: true,
      store: {
        getAccountPlans: async () => entries,
        getRevision: async ({ jobId }) => ({
          status, lotId: entries.find((entry) => entry.jobId === jobId).lotId, approvedAt: null,
        }),
      },
    },
  };
}

/** A reply that keeps every rule: one sentence per group, each fact once. */
export function goodReply(facts) {
  const groups = [...new Set(facts.map(({ group }) => group))];
  return {
    sentences: groups.map((group) => ({
      group,
      text: `The page shows ${facts.filter((entry) => entry.group === group).map(({ id }) => `{${id}}`).join(" and ")}.`,
    })),
  };
}
