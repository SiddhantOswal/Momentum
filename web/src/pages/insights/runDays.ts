import type { RunDates } from "./page";

export type Day = RunDates["days"][number];

const dayFormat = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: "UTC" });
/** "2026-11-12" as "12 Nov". */
export const shortDay = (date: string) => {
  const part = Object.fromEntries(dayFormat.formatToParts(new Date(date)).map(({ type, value }) => [type, value]));
  return `${part.day} ${part.month}`;
};

const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
/** "2026-11" as "November 2026". */
export const monthLabel = (month: string) => monthFormat.format(new Date(`${month}-01`));
