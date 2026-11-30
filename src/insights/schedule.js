// Delivery and planning figures for planned lots (ADR-0016). Dates are calendar days written
// as YYYY-MM-DD, and "today" is the day in the plant's time zone, decided by the caller.

const DAY_MS = 86_400_000;
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function dueState({ dueDate, dueDateSource }, today) {
  if (dueDate === null) return { dueDate, dueDateSource, daysRemaining: null, late: null };
  const daysRemaining = (Date.parse(dueDate) - Date.parse(today)) / DAY_MS;
  return { dueDate, dueDateSource, daysRemaining, late: daysRemaining < 0 };
}

/** The latest plan's dates. Nothing records dispatch, so it carries no date or state of its own. */
export function deliveryOf(plan, today) {
  const { lotId, jobId, itemCode, plannedAt, status, approvedAt } = plan;
  return {
    ...dueState(plan, today),
    lotId, jobId, itemCode, plannedAt, status, approvedAt,
    dispatch: { status: "not_connected" },
  };
}

/** Earliest due date first and missing dates last, then planned time, then job ID. */
const byDueDate = (a, b) => Number(a.dueDate === null) - Number(b.dueDate === null) ||
  order(a.dueDate, b.dueDate) ||
  Date.parse(a.plannedAt) - Date.parse(b.plannedAt) ||
  order(a.jobId, b.jobId);

export function planningRows(plans, today) {
  return plans.map((plan) => {
    const { lotId, jobId, itemCode, quantity, plannedAt, status } = plan;
    return { ...dueState(plan, today), lotId, jobId, itemCode, quantity, plannedAt, status };
  }).sort(byDueDate);
}
