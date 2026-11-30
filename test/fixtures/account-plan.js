import { jobSheetFixture } from "./job-sheet.js";

const settings = ({ levers, risk }) => ({
  levers,
  risk: {
    scrapPct: risk.totalScrapPct, scrapKg: risk.totalScrapKg, scrapCost: risk.scrapCost,
    currency: risk.currency, primaryDefect: risk.primaryDefect,
  },
});

/** The part of an index entry the planner supplies; the store adds the lot, job, revision and time. */
export const planFields = (overrides = {}) => structuredClone({
  orderId: "TEST-PO-1", itemCode: "SKU-TEST-42", quantity: 100, inkColors: 2,
  dueDate: "2026-12-10", dueDateSource: "order_review",
  baseline: settings(jobSheetFixture.baseline), recommended: settings(jobSheetFixture.recommended),
  changes: [{ lever: "rollTempC", from: 160, to: 165 }],
  savings: { kg: 0, amount: 0, currency: "INR" },
  ...overrides,
});
