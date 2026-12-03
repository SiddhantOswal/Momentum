// Loaded only when the run-date card has data, so Recharts stays out of the first download.
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { formatNumber } from "../../lib/api";
import { counted } from "./months";
import { kilograms } from "./page";
import { shortDay, type Day } from "./runDays";

function DayTip({ active, payload }: TooltipContentProps) {
  const day = payload?.[0]?.payload as Day | undefined;
  if (!active || !day) return null;
  return (
    <div className="in-tip">
      <b>{shortDay(day.runDate)}, {counted(day.lots, "lot", "lots")}</b>
      <span>Entered setup {kilograms(day.enteredScrapKg)}</span>
      <span>Momentum setup {kilograms(day.momentumScrapKg)}</span>
    </div>
  );
}

const reducedMotion = () => typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Grouped bars per run date, oldest on the left. */
export default function RunDatesChart({ days, title }: { days: Day[]; title: string }) {
  const animate = !reducedMotion();
  return (
    <BarChart data={days} responsive style={{ width: "100%", height: 280 }} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
      title={title} barGap={2} barCategoryGap="22%" maxBarSize={56}>
      <CartesianGrid vertical={false} />
      <XAxis dataKey="runDate" tickFormatter={shortDay} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
      <YAxis width={58} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatNumber(value, 1)}
        label={{ value: "Predicted scrap (kg)", angle: -90, position: "insideLeft", offset: 10, style: { textAnchor: "middle" } }} />
      <Tooltip content={DayTip} cursor={{ fill: "var(--ln)", opacity: 0.5 }} isAnimationActive={false} />
      <Bar dataKey="enteredScrapKg" name="Entered setup" className="in-run-entered" fill="var(--bar0)" radius={[3, 3, 0, 0]} isAnimationActive={animate} />
      <Bar dataKey="momentumScrapKg" name="Momentum setup" className="in-run-momentum" fill="var(--ac)" radius={[3, 3, 0, 0]} isAnimationActive={animate} />
    </BarChart>
  );
}
