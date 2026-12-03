import { lazy, Suspense, useId, useState } from "react";
import { Card } from "../../components/m";
import { SectionState } from "./LotState";
import { counted } from "./months";
import { kilograms, money, type PageSection, type RunDates } from "./page";
import { monthLabel, shortDay, type Day } from "./runDays";

const RunDatesChart = lazy(() => import("./RunDatesChart"));

const signedKg = (value: number) => kilograms(value).replace(/^-/, "−");

/** The month's sums. The amount is left out when the month's lots do not share one currency. */
function totals(days: Day[]) {
  const sum = (pick: (day: Day) => number) => days.reduce((total, day) => total + pick(day), 0);
  const currencies = new Set(days.map((day) => day.savings.currency));
  const [currency] = currencies;
  return {
    lots: sum((day) => day.lots), boxes: sum((day) => day.boxes),
    entered: sum((day) => day.enteredScrapKg), momentum: sum((day) => day.momentumScrapKg), kg: sum((day) => day.savings.kg),
    amount: currencies.size === 1 && currency ? { value: sum((day) => day.savings.amount ?? 0), currency } : null,
  };
}

function Month({ days }: { days: Day[] }) {
  const months = [...new Set(days.map((day) => day.runDate.slice(0, 7)))];
  const [chosen, setChosen] = useState(months[0]);
  const month = months.includes(chosen) ? chosen : months[0];
  // The server sends the newest date first; the chart reads left to right in date order.
  const shown = days.filter((day) => day.runDate.startsWith(month)).reverse();
  const sum = totals(shown);
  const pickId = useId();
  const title = `Predicted scrap by run date, ${monthLabel(month)}`;
  return (
    <>
      <div className="in-pick in-run-top">
        <ul className="in-key" aria-label="Bars">
          <li><i style={{ background: "var(--bar0)" }} aria-hidden="true" />Entered setup</li>
          <li><i style={{ background: "var(--ac)" }} aria-hidden="true" />Momentum setup</li>
        </ul>
        {months.length > 1 && (
          <span className="in-run-month">
            <label htmlFor={pickId} className="lb">Month</label>
            <select id={pickId} value={month} onChange={(event) => setChosen(event.target.value)}>
              {months.map((key) => <option key={key} value={key}>{monthLabel(key)}</option>)}
            </select>
          </span>
        )}
      </div>
      <div className="in-run-chart">
        <Suspense fallback={null}><RunDatesChart days={shown} title={title} /></Suspense>
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead><tr><th scope="col">Run date</th><th scope="col">Lots</th><th scope="col">Entered setup</th><th scope="col">Momentum setup</th></tr></thead>
        <tbody>
          {shown.map((day) => (
            <tr key={day.runDate}>
              <th scope="row">{shortDay(day.runDate)}</th><td>{day.lots}</td><td>{kilograms(day.enteredScrapKg)}</td><td>{kilograms(day.momentumScrapKg)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="in-run-total">
        {monthLabel(month)}: {counted(sum.lots, "lot", "lots")}, {counted(sum.boxes, "box", "boxes")}.
        {" "}Predicted scrap {kilograms(sum.entered)} with the entered setup and {kilograms(sum.momentum)} with Momentum's.
        {" "}Predicted saving {signedKg(sum.kg)}{sum.amount && `, ${money(sum.amount.value, sum.amount.currency)}`}.
      </p>
    </>
  );
}

/** The account's planned lots by the run date the operator entered (ARC-FIN-INS-12). */
export function PlannedRunDates({ runDates }: { runDates: PageSection<RunDates> }) {
  return (
    <Card span={12} title="Planned lots by run date" className="in-runs">
      {runDates.status === "ready"
        ? <Month days={runDates.data.days} />
        : <SectionState section={runDates} card="planned lots by run date" reading="Reading planned lots…"
          empty="No lots are planned yet." unavailable="The planned lots could not be read." notConfigured="Stored job sheets are not connected." />}
    </Card>
  );
}
