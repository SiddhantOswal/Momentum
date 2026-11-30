// en-US abbreviates September as "Sep", as the design does; en-GB writes "Sept".
const shortMonth = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/** "2026-05" as "May". */
export const monthName = (month: string) => shortMonth.format(new Date(`${month}-01`));

export const counted = (count: number, one: string, many: string) => `${count.toLocaleString("en-IN")} ${count === 1 ? one : many}`;
