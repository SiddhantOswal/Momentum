// Planned lots per run date (ARC-FIN-INS-12). The figures are the stored job sheets' own: predicted
// scrap for the entered setup and for Momentum's, and the stored saving. Nothing is worked out again.

export const RUN_DATE_LIMIT = 62;

/** The job ID prefix of the signed-in account's job sheets, from the session and never the request. */
export const accountJobPrefix = (principal, namespace) => `JOB-${namespace}-${principal.sessionId}-`;

/**
 * One row per lot: the job sheet of the highest revision that still counts. A replaced draft and
 * its replacement are two job sheets of the same lot, and only the lot store knows which is current.
 */
export function currentPerLot(rows, revisions) {
  const latest = new Map();
  rows.forEach((row, index) => {
    const revision = revisions[index];
    if (!revision) return;
    const held = latest.get(revision.lotId);
    if (!held || revision.number > held.number) latest.set(revision.lotId, { number: revision.number, row });
  });
  return [...latest.values()].map(({ row }) => row);
}

/** Sums per run date, newest date first. A date whose lots carry more than one currency shows no amount. */
export function runDates(rows) {
  const days = new Map();
  for (const row of rows) {
    const day = days.get(row.runDate) ?? {
      runDate: row.runDate, lots: 0, boxes: 0, enteredScrapKg: 0, momentumScrapKg: 0,
      savings: { kg: 0, amount: 0, currency: row.currency },
    };
    day.lots += 1;
    day.boxes += row.quantity;
    day.enteredScrapKg += row.enteredScrapKg;
    day.momentumScrapKg += row.momentumScrapKg;
    day.savings.kg += row.savingsKg;
    if (day.savings.currency === row.currency) day.savings.amount += row.savingsCost;
    else day.savings = { kg: day.savings.kg, amount: null, currency: null };
    days.set(row.runDate, day);
  }
  return [...days.values()]
    .sort((a, b) => (a.runDate < b.runDate ? 1 : a.runDate > b.runDate ? -1 : 0))
    .slice(0, RUN_DATE_LIMIT);
}
