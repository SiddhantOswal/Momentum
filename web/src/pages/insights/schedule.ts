import { counted } from "./months";

/** How far the due date is, in the server's whole days. */
export function daysToDue(days: number) {
  if (days === 0) return "Due today";
  return days > 0 ? `${counted(days, "day", "days")} remaining` : `${counted(-days, "day", "days")} past due`;
}
