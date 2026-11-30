import { useEffect, useState } from "react";
import { formatMoney, formatNumber, getJson, type Defect, type Result } from "../../lib/api";
import type { LiveLot } from "../../lib/live";

type PlanSettings = { risk: { scrapKg: number; scrapCost: number; currency: string; primaryDefect: Defect } };

/** The latest plan in GET /insights/page, mirroring src/insights/contracts.js; only the fields the cards read. */
export type LatestPlan = {
  jobId: string; orderId: string; itemCode: string; quantity: number;
  baseline: PlanSettings; recommended: PlanSettings;
  changes: { lever: string; from: number | string; to: number | string }[];
  savings: { kg: number; amount: number; currency: string };
};
type PageResponse = {
  generatedAt: string;
  sections: { latestPlan: { status: "ready"; data: LatestPlan } | { status: "empty" | "unavailable" } };
};

export type LatestLot =
  | { status: "reading" }
  | { status: "empty" }
  | { status: "unavailable"; retry: () => void }
  | { status: "ready"; plan: LatestPlan };

/**
 * The latest planned lot, read again when the live view reports a lot newer than the last
 * response. An answer is used only by the request that asked for it, so no earlier figure
 * stays on screen while the next one loads.
 */
export function useLatestLot(lots: LiveLot[]): LatestLot {
  const [request, setRequest] = useState(0);
  const [answer, setAnswer] = useState<{ request: number; result: Result<PageResponse> }>();
  useEffect(() => {
    const controller = new AbortController();
    getJson<PageResponse>("/insights/page", controller.signal).then((result) => {
      if (!controller.signal.aborted) setAnswer({ request, result });
    });
    return () => controller.abort();
  }, [request]);

  const result = answer?.request === request ? answer.result : undefined;
  const readAgain = () => setRequest((n) => n + 1);
  const lastUpdate = Math.max(0, ...lots.map((lot) => Date.parse(lot.updatedAt)));
  const readAt = result?.ok ? Date.parse(result.data.generatedAt) : undefined;
  // Keyed to the live update alone: a server clock that runs behind must not cause a loop.
  useEffect(() => {
    if (readAt !== undefined && lastUpdate > readAt) readAgain();
  }, [lastUpdate]);

  if (!result) return { status: "reading" };
  const section = result.ok ? result.data.sections?.latestPlan : undefined;
  if (section?.status === "ready") return { status: "ready", plan: section.data };
  if (section?.status === "empty") return { status: "empty" };
  return { status: "unavailable", retry: readAgain };
}

export const money = (value: number, currency: string) => formatMoney(value, currency).replace(/^-/, "−");
export const kilograms = (value: number) => `${formatNumber(value, 1)} kg`;
