import { useEffect, useRef, useState } from "react";
import { formatMoney, formatNumber, getJson, type Defect, type Result } from "../../lib/api";
import { isReceived, type FloorView } from "../../lib/live";

type PlanSettings = { risk: { scrapKg: number; scrapCost: number; currency: string; primaryDefect: Defect } };

/** The latest plan in GET /insights/page, mirroring src/insights/contracts.js; only the fields the cards read. */
export type LatestPlan = {
  jobId: string; orderId: string; itemCode: string; quantity: number;
  baseline: PlanSettings; recommended: PlanSettings;
  changes: { lever: string; from: number | string; to: number | string }[];
  savings: { kg: number; amount: number; currency: string };
};
export type PlanStatus = "draft" | "approving" | "approved";

export type History = {
  months: { month: string; lots: number; boxes: number; mainDefect: Record<Defect, { lots: number; sharePct: number | null }> }[];
};
export type JobCardFigures = { itemCode: string; approvedAt: string; bytes: number; pages: number };
export type SuiteResult = {
  id: "unit" | "evals_offline" | "browser" | "web_build"; status: "passed" | "failed" | "not_run";
  total: number | null; passed: number | null; failed: number | null; skipped: number | null;
};
export type SoftwareChecksFigures = { testedCommit: string; testedAt: string; suites: SuiteResult[] };
export type PhotoAccuracyFigures = { ranAt: string; model: string; total: number; matched: number; mismatched: number; failed: number };
type DueState = { dueDate: string | null; daysRemaining: number | null; late: boolean | null };
export type Delivery = DueState & { itemCode: string; plannedAt: string; status: PlanStatus; approvedAt: string | null };
export type Planning = { rows: (DueState & { jobId: string; itemCode: string; quantity: number; plannedAt: string; status: PlanStatus })[] };
/** GET /insights/run-dates, newest run date first. A date whose lots carry more than one currency has no amount. */
export type RunDates = {
  days: {
    runDate: string; lots: number; boxes: number; enteredScrapKg: number; momentumScrapKg: number;
    savings: { kg: number; amount: number | null; currency: string | null };
  }[];
};

type Section<T> = { status: "ready"; data: T } | { status: "empty" } | { status: "unavailable"; reason?: string };
type Sections = {
  latestPlan: Section<LatestPlan>; history: Section<History>; jobCard: Section<JobCardFigures>;
  delivery: Section<Delivery>; planning: Section<Planning>;
  softwareChecks: Section<SoftwareChecksFigures>; photoAccuracy: Section<PhotoAccuracyFigures>;
};
type PageResponse = { generatedAt: string; sections: Sections };
type RunDatesResponse = { runDates: Section<RunDates> };

/** One section of the page as a card shows it. */
export type PageSection<T> =
  | { status: "reading" }
  | { status: "empty" }
  | { status: "unavailable"; reason?: string; retry: () => void }
  | { status: "ready"; data: T };

export type LatestLot = PageSection<LatestPlan>;
export type InsightsPage = { [Name in keyof Sections]: Sections[Name] extends Section<infer T> ? PageSection<T> : never }
  & { runDates: PageSection<RunDates> };

/**
 * GET /insights/page and GET /insights/run-dates, read again when the live lot list changes in
 * any way and when the tab comes back into view, where another account may have signed in
 * meanwhile. An answer is used only by the request that asked for it, so no earlier figure stays
 * on screen while the next one loads. The run dates come apart because their query is slower.
 */
export function useInsightsPage(view: FloorView): InsightsPage {
  const [request, setRequest] = useState(0);
  const [answer, setAnswer] = useState<{ request: number; result: Result<PageResponse> }>();
  const [days, setDays] = useState<{ request: number; result: Result<RunDatesResponse> }>();
  useEffect(() => {
    const controller = new AbortController();
    getJson<PageResponse>("/insights/page", controller.signal).then((result) => {
      if (!controller.signal.aborted) setAnswer({ request, result });
    });
    getJson<RunDatesResponse>("/insights/run-dates", controller.signal).then((result) => {
      if (!controller.signal.aborted) setDays({ request, result });
    });
    return () => controller.abort();
  }, [request]);

  const result = answer?.request === request ? answer.result : undefined;
  const dayResult = days?.request === request ? days.result : undefined;
  const readAgain = () => setRequest((n) => n + 1);
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === "visible") readAgain(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const lots = isReceived(view)
    ? JSON.stringify(view.lots.map((lot) => [lot.lotId, lot.jobId, lot.status, lot.updatedAt]).sort())
    : undefined;
  const seen = useRef(lots);
  // The first list has no earlier one to differ from, so its times are compared with the response.
  const untimed = useRef(false);
  useEffect(() => {
    if (lots === undefined || lots === seen.current) return;
    if (seen.current === undefined) untimed.current = true;
    else {
      untimed.current = false;
      readAgain();
    }
    seen.current = lots;
  }, [lots]);
  useEffect(() => {
    if (!untimed.current || !result) return;
    // Compared once only: a server clock that runs behind must not cause a loop.
    untimed.current = false;
    if (result.ok && view.lots.some((lot) => Date.parse(lot.updatedAt) > Date.parse(result.data.generatedAt))) readAgain();
  }, [lots, result]);

  function shown<T>(section: Section<T> | undefined): PageSection<T> {
    if (section?.status === "ready" || section?.status === "empty") return section;
    return { status: "unavailable", reason: section?.reason, retry: readAgain };
  }
  function read<T>(pick: (sections: Sections) => Section<T> | undefined): PageSection<T> {
    if (!result) return { status: "reading" };
    return shown(result.ok && result.data.sections ? pick(result.data.sections) : undefined);
  }

  return {
    latestPlan: read((s) => s.latestPlan),
    history: read((s) => s.history),
    jobCard: read((s) => s.jobCard),
    delivery: read((s) => s.delivery),
    planning: read((s) => s.planning),
    runDates: dayResult ? shown(dayResult.ok ? dayResult.data.runDates : undefined) : { status: "reading" },
    softwareChecks: read((s) => s.softwareChecks),
    photoAccuracy: read((s) => s.photoAccuracy),
  };
}

export const money = (value: number, currency: string) => formatMoney(value, currency).replace(/^-/, "−");
export const kilograms = (value: number) => `${formatNumber(value, 1)} kg`;

/** "25 Sep 2026": day first, with the month spelled as on the charts. */
const dateIn = (timeZone: string) => {
  const format = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", year: "numeric", timeZone });
  return (date: Date) => {
    const part = Object.fromEntries(format.formatToParts(date).map(({ type, value }) => [type, value]));
    return `${part.day} ${part.month} ${part.year}`;
  };
};
const calendarDate = dateIn("UTC");
const plantDate = dateIn("Asia/Kolkata");

/** A YYYY-MM-DD due date, which names a day and not an instant. */
export const dueDay = (date: string) => calendarDate(new Date(date));
/** The day an instant fell on at the plant, the same day the server counts late lots by. */
export const plantDay = (instant: string) => plantDate(new Date(instant));
