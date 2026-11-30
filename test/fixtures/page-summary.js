import modelAcceptanceConfig from "../../config/model-acceptance.json" with { type: "json" };
import { planFields } from "./account-plan.js";
import { HISTORY_MONTHS } from "../../src/google-cloud/insights-history-service.js";
import { DefectSchema } from "../../src/schemas.js";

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

/** Seven months as the history service returns them, from lot and box counts per defect. */
export function historyMonths(counts = {
  "2026-05": { WARP: [6, 6000], DELAM: [2, 1500] },
  "2026-09": { WARP: [3, 2500], DELAM: [5, 4100] },
}) {
  return HISTORY_MONTHS.map((month) => {
    const groups = DefectSchema.options.map((defect) => [defect, counts[month]?.[defect] ?? [0, 0]]);
    const [lots, boxes] = [0, 1].map((at) => groups.reduce((sum, [, group]) => sum + group[at], 0));
    return {
      month, lots, boxes,
      mainDefect: Object.fromEntries(groups.map(([defect, [count]]) =>
        [defect, { lots: count, sharePct: lots ? (count / lots) * 100 : null }])),
    };
  });
}

/** The least of a PDF the page counter reads, padded to the given size. */
export function cardFile(pages, size) {
  const text = `<< /Type /Pages /Count ${pages} >>\n${"<< /Type /Page >>\n".repeat(pages)}`;
  return Buffer.from(text.padEnd(size, " "), "latin1");
}

/** The snapshot's sources over fixed records, in the shape the turn runner's deps carry them. */
export function summaryDeps(entries, { status = "CURRENT", months = historyMonths(), card = cardFile(2, 12345) } = {}) {
  return {
    servicePorts: {
      availability: { queryMonthlyHistory: true, getJobCard: true },
      queryMonthlyHistory: async () => ({ ok: true, months }),
      getJobCard: async () => ({ ok: true, bytes: card }),
    },
    modelAcceptanceConfig,
    now: () => Date.parse("2026-11-30T06:30:00Z"),
    log: () => {},
    lotRevisions: {
      enabled: true,
      store: {
        getAccountPlans: async () => entries,
        getRevision: async ({ jobId }) => ({
          status, lotId: entries.find((entry) => entry.jobId === jobId).lotId,
          approvedAt: status === "APPROVED" ? "2026-11-29T05:00:00.000Z" : null,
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
