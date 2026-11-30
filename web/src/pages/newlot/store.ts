import { useSyncExternalStore } from "react";
import { onSignedOut } from "../../lib/api";
import { LEVERS, type LeverKey } from "../../lib/session";
import type { Explanation, Extraction, JobSheet, PlanOutputs, PlanResult, Revision } from "./api";

/** The five approved sample orders the backend serves from /samples. */
export const SAMPLES = [
  // The same context as the server's SAMPLE_ORDER_CONTEXT; paper type and supplier are sample defaults.
  { id: "PO1", label: "PO1 Single line", file: "PO1_ClientA_single_B1047.pdf", context: { orderId: "TEST-CLA/PO/2026/1047", paperType: "RECYCLED", paperSupplier: "SUP-D" } },
  { id: "PO2", label: "PO2 Multi-line", file: "PO2_ClientA_multiline.pdf", context: { orderId: "TEST-CLA/PO/2026/1052", paperType: "RECYCLED", paperSupplier: "SUP-D" } },
  { id: "PO3", label: "PO3 Fitment", file: "PO3_ClientP_electronics_with_fitment.pdf", context: { orderId: "TEST-CLP/2026-27/0388", paperType: "RECYCLED", paperSupplier: "SUP-D" } },
  { id: "PO4", label: "PO4 Review", file: "PO4_ClientQ_ambiguous_set.pdf", context: { orderId: "TEST-CLQ/PUR/0915", paperType: "RECYCLED", paperSupplier: "SUP-D" } },
  { id: "PO5", label: "PO5 Scan", file: "PO5_ClientB_scanned.jpg", context: { orderId: "TEST-CLB/PO/2026/219", paperType: "RECYCLED", paperSupplier: "SUP-D" } },
] as const;
export type SampleId = (typeof SAMPLES)[number]["id"];

export const CONDITION_FIELDS = [
  { key: "ambientRhPct", label: "Humidity", unit: "%" },
  { key: "paperMoisturePct", label: "Paper moisture", unit: "%" },
  { key: "ambientTempC", label: "Ambient temperature", unit: "°C" },
  { key: "runDate", label: "Run date", unit: "" },
  { key: "shift", label: "Shift", unit: "" },
] as const;
export type ConditionKey = (typeof CONDITION_FIELDS)[number]["key"];
export type ConditionValues = Record<ConditionKey, string>;

/** Where a condition value on the form came from. Only the server's own responses set "weather" or "dataset". */
export type FieldSource =
  | { kind: "weather"; observedAt: string; observationId?: string; location?: string }
  | { kind: "dataset"; simulated: boolean; recordedAt: string; readingId?: string }
  | { kind: "operator" };

export type OrderContext = { orderId: string; paperType: string; paperSupplier: string };

export type LotState = {
  file?: { name: string; size: number; sample?: SampleId };
  context: OrderContext;
  extraction?: Extraction;
  lineIndex?: number;
  itemCode: string;
  quantity: string;
  checks: [boolean, boolean, boolean];
  orderConfirmed: boolean;
  conditions: ConditionValues;
  sources: Partial<Record<ConditionKey, FieldSource>>;
  levers: Record<LeverKey, string>;
  idempotency?: { fingerprint: string; key: string };
  lotId?: string;
  /** The inputs the current plan was made from, to tell when the form no longer matches it. */
  plannedInputs?: { conditions: ConditionValues; levers: Record<LeverKey, string> };
  plan?: PlanResult;
  /** A plan that stopped at the explanation step, with the outputs it finished. */
  partial?: { outputs: PlanOutputs; message: string };
  explanation?: Explanation;
  /** Set when the server reports the draft as replaced (supersede on edit, or the approve guard). */
  stale?: { jobId: string; number?: number; message: string };
  approved?: { jobSheet: JobSheet; revision?: Revision };
};

const blankConditions = (): ConditionValues => ({ ambientRhPct: "", paperMoisturePct: "", ambientTempC: "", runDate: "", shift: "" });
const blankLevers = () => Object.fromEntries(LEVERS.map((lever) => [lever.key, ""])) as Record<LeverKey, string>;

const emptyLot = (): LotState => ({
  context: { orderId: "", paperType: "", paperSupplier: "" },
  itemCode: "", quantity: "", checks: [false, false, false], orderConfirmed: false,
  conditions: blankConditions(), sources: {}, levers: blankLevers(),
});

const KEY = "momentum-new-lot";

function load(): LotState {
  try {
    const saved = sessionStorage.getItem(KEY);
    return saved ? { ...emptyLot(), ...JSON.parse(saved) } : emptyLot();
  } catch {
    return emptyLot();
  }
}

let state: LotState = load();
const listeners = new Set<() => void>();

// The uploaded file stays in memory only; a sample can be fetched again after a reload.
let orderFile: File | undefined;
export const getOrderFile = () => orderFile;
export const setOrderFile = (file: File | undefined) => { orderFile = file; };

export function clearLocalLot() {
  state = emptyLot();
  orderFile = undefined;
  try { sessionStorage.removeItem(KEY); } catch { /* Storage may be unavailable. */ }
  for (const listener of listeners) listener();
}

onSignedOut(clearLocalLot);

export function getLot() { return state; }

/**
 * A sample started after an approval is a new lot. A lot still in progress is kept, and so is
 * this tab's lot when the link opens elsewhere.
 */
export function startSampleLot(
  click: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean },
  listed: readonly { jobId?: string; status: string }[],
) {
  const jobId = state.plan?.jobSheet.jobId;
  // The lot list also shows an approval made on another screen or device.
  const finished = state.approved !== undefined ||
    (jobId !== undefined && listed.some((lot) => lot.jobId === jobId && lot.status === "approved"));
  if (finished && !click.metaKey && !click.ctrlKey && !click.shiftKey && !click.altKey) clearLocalLot();
}

/** A stored card as the approval page reads it, without touching the lot in progress in this tab. */
export const lotFromRecord = ({ jobSheet, revision }: { jobSheet: JobSheet; revision?: Revision }): LotState => ({
  ...emptyLot(), itemCode: jobSheet.order.itemCode, lotId: revision?.lotId, plan: { jobSheet, revision },
});

export function updateLot(change: Partial<LotState> | ((current: LotState) => Partial<LotState>)) {
  const patch = typeof change === "function" ? change(state) : change;
  state = { ...state, ...patch };
  try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* The page still works without the saved copy. */ }
  for (const listener of listeners) listener();
}

/**
 * Records that the server replaced the draft. The idempotency key goes with it: reusing the key
 * would replay the replaced revision instead of planning a new one.
 */
export function markStale(stale: NonNullable<LotState["stale"]>) {
  updateLot({ stale, idempotency: undefined });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLot(): LotState {
  return useSyncExternalStore(subscribe, getLot);
}

/** The form's values differ from the ones the current plan was made from. */
export function inputsChanged(lot: LotState) {
  const planned = lot.plannedInputs;
  if (!planned) return false;
  return JSON.stringify(planned.conditions) !== JSON.stringify(lot.conditions) || JSON.stringify(planned.levers) !== JSON.stringify(lot.levers);
}

