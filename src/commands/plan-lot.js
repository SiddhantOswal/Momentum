import { typedRangeIssue } from "../condition-guard.js";
import {
  CONDITION_UNITS, confirmClaimedSources, exampleValue, operatorValue, PROVENANCE_FIELDS, WEATHER_CLAIM_FIELDS,
} from "../condition-provenance.js";
import { demoJobIdentity, demoOwnsLot, isDemoPrincipal } from "../hackathon-demo-auth.js";
import { accountPlanFields, orderDueDate } from "../insights/account-plan.js";
import { createJobRequestIdentity } from "../job-idempotency.js";
import {
  LeversSchema,
  ManualRunConditionsSchema,
  OperatorItemConfirmationSchema,
  OrderOperatorFieldsSchema,
} from "../schemas.js";
import { revisionFingerprint } from "../revision-fingerprint.js";
import { AccountPlanEntrySchema, LotIdSchema } from "../state-schemas.js";
import { accountJobIdentity, accountOwnsLot, isSessionPrincipal } from "../user-session-auth.js";
import { liveActor, liveLot } from "./live-events.js";
import { foreignLot, lotFailure, lotStoreFailure } from "./lot-access.js";
import { readPurchaseOrderUpload } from "./purchase-order-upload.js";
import { PAPER_MOISTURE_EXAMPLE_PCT } from "./update-conditions.js";
import { validateWith, validationFailure } from "./validation.js";

const ORDER_ID_MAX_LENGTH = AccountPlanEntrySchema.shape.orderId.maxLength;
const ITEM_CODE_MAX_LENGTH = AccountPlanEntrySchema.shape.itemCode.maxLength;

// The request already carried these values and a supervisor confirmed them, so they are frozen as confirmed.
// A value keeps the source the server could confirm. Paper moisture planned at its example value keeps
// that label: the person confirmed the plan with the example on screen, but it did not come from the reel.
function frozenConditions(manualConditions, { moistureSource, confirmedSources }) {
  return Object.keys(CONDITION_UNITS)
    .filter((field) => manualConditions[field] !== undefined && manualConditions[field] !== null)
    .map((field) => confirmedSources.get(field) ??
      (field === "paperMoisturePct" && moistureSource === "example" ? exampleValue : operatorValue)(field, manualConditions[field]));
}

// Optional form fields naming the reading a value was filled from.
function sourceClaims(fields) {
  const claimed = (names, suffix) => Object.fromEntries(names
    .filter((field) => typeof fields[`${field}${suffix}`] === "string" && fields[`${field}${suffix}`].trim() !== "")
    .map((field) => [field, fields[`${field}${suffix}`].trim()]));
  return {
    observationIds: claimed(WEATHER_CLAIM_FIELDS, "ObservationId"),
    readingIds: claimed(PROVENANCE_FIELDS, "ReadingId"),
  };
}

/**
 * The per-session daily plan limit, checked before anything is written or planned. It applies
 * where the budget store is configured and the caller has a verified session; the request identity is
 * the key, so a replay of a plan already counted is not counted again. Returns a refusal or nothing.
 */
async function admitPlan({ principal, identity, servicePorts, signal }) {
  const admit = servicePorts?.geminiUsage?.admitPlan;
  if (typeof admit !== "function" || !(isDemoPrincipal(principal) || isSessionPrincipal(principal))) return undefined;
  let result;
  try {
    result = await admit({ principal, planKey: identity.keyHash, signal });
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error;
    result = { ok: false, code: "BUDGET_UNAVAILABLE" };
  }
  if (result?.ok) return undefined;
  if (result?.code === "PLAN_DAILY_LIMIT_REACHED") {
    return {
      ok: false, status: 429,
      error: { code: "PLAN_DAILY_LIMIT_REACHED", message: "This session has planned today's limit of lots.", retryAfterSeconds: result.retryAfterSeconds },
    };
  }
  return { ok: false, status: 503, error: { code: "SERVICE_UNAVAILABLE", message: "The plan limit could not be checked, so nothing was planned." } };
}

async function correctListing({ sheet, principal, lotRevisions, liveStore, signal }) {
  let latest;
  try {
    latest = await lotRevisions.store.getRevision({ jobId: sheet.jobId, signal });
  } catch (error) {
    if (error?.name === "AbortError") throw error;
    console.warn(JSON.stringify({ event: "momentum_live_listing_not_checked", jobId: sheet.jobId, code: error?.code ?? "UNEXPECTED_ERROR" }));
    return;
  }
  if (latest?.status === "SUPERSEDED") await liveStore.retire(sheet.jobId);
  if (latest?.status === "APPROVED") await liveStore.publish({ lot: liveLot({ ...sheet, status: "APPROVED" }, "approved") });
}

/**
 * Registers the PENDING revision before planning (design 3.2, step 4). Without
 * an explicit lot ID the lot is derived from the request, so every plan has a
 * revision for the approve guard to check.
 */
async function registerRevision({ lotId: requestedLotId, identity, conditions, principal, lotRevisions, signal }) {
  const account = isSessionPrincipal(principal);
  const lotId = requestedLotId ?? `LOT-${account ? "USER" : "HACK"}-${principal.sessionId}-${identity.keyHash.slice(0, 12)}`;
  if (!(account ? accountOwnsLot(principal, lotId) : demoOwnsLot(principal, lotId))) {
    return lotFailure(403, "DEMO_SCOPE_REQUIRED", "This lot does not belong to this session.");
  }
  try {
    const registered = await lotRevisions.store.registerPending({
      lotId, ownerSessionId: principal.sessionId, jobId: identity.jobId,
      requestFingerprint: identity.fingerprint, conditions, signal,
    });
    if (registered.ok) return { ok: true, lotId, registered };
    return registered.code === "REVISION_CONFLICT"
      ? { ok: false, error: { code: "CONFLICT", message: "This idempotency key was used for a different request." } }
      : lotFailure(403, "DEMO_SCOPE_REQUIRED", "This lot does not belong to this session.");
  } catch (error) {
    return lotStoreFailure(error);
  }
}

/** Makes the revision CURRENT once its draft is stored, or marks it FAILED when planning failed. */
async function finishRevision({ result, lot, identity, conditions, due, lotRevisions, liveStore, signal }) {
  const { store } = lotRevisions;
  const { lotId, registered } = lot;
  const done = (revision) => ({
    ...result,
    revision: { lotId, number: revision.number, fingerprint: revision.revisionFingerprint, status: revision.status },
  });
  if (!result.ok || !result.jobSheet) {
    // Another request holding the same key still owns the pending revision.
    if (result.error?.code !== "IDEMPOTENCY_IN_PROGRESS") {
      await store.markFailed({ lotId, jobId: identity.jobId, signal }).catch(() => undefined);
    }
    return result;
  }
  // A replay of a draft that was already finished, approved or replaced reports the stored state.
  if (registered.reused && registered.revision.status !== "PENDING") return done(registered.revision);
  try {
    const made = await store.makeCurrent({
      lotId, jobId: identity.jobId, signal,
      plan: accountPlanFields(result.jobSheet, due),
      revisionFingerprint: revisionFingerprint({
        jobSheet: result.jobSheet, lotId, number: registered.revision.number,
        requestFingerprint: identity.fingerprint, conditions,
      }),
    });
    if (!made.ok) return lotFailure(409, "REVISION_CONFLICT", "The lot changed while this draft was being prepared. Plan the lot again.");
    if (made.replacedJobId) await liveStore.retire(made.replacedJobId);
    return done(made.revision);
  } catch (error) {
    return lotStoreFailure(error);
  }
}

/**
 * Plans one lot from a purchase order, confirmed item, shift, conditions and
 * machine settings, and stores the draft JobSheet. `fields` holds the request
 * as multipart fields (strings plus the `file` upload), exactly as the
 * dashboard form sends them; `confirmedLineIndex` is one-based.
 */
export async function planLot({ fields = {}, idempotencyKey } = {}, {
  principal,
  signal,
  submitJob,
  liveStore,
  hackathonAuth,
  demoMode,
  executionMode,
  purchaseOrderPolicy,
  lotRevisions,
  servicePorts,
  now = Date.now,
}) {
  // A lot ID is part of the request identity, so two lots with the same inputs never share a job.
  const lotField = typeof fields.lotId === "string" && fields.lotId.trim() !== "" ? validateWith(LotIdSchema, fields.lotId, "Lot ID failed validation.") : undefined;
  if (lotField && !lotField.ok) return lotField.failure;
  const lotId = lotField?.data;
  const upload = await readPurchaseOrderUpload(fields.file, {
    invalidMessage: "Job request is invalid.",
    executionMode,
    purchaseOrderPolicy,
    uploadsOpen: Boolean(servicePorts?.orderUpload),
  });
  if (!upload.ok) return upload;
  const { fileBytes } = upload;

  const rawOperatorFields = {};
  for (const field of ["orderId", "paperType", "paperSupplier"]) {
    const value = fields[field];
    if (typeof value === "string" && value.trim() !== "") rawOperatorFields[field] = value;
  }
  const operatorFields = OrderOperatorFieldsSchema.safeParse(rawOperatorFields);
  const numericLevers = new Set([
    "sfSpeedMpm", "rollTempC", "gumViscositySec", "dryingHours", "printSpeedSpm",
  ]);
  const rawLevers = {};
  for (const field of [
    "sfSpeedMpm", "rollTempC", "gumApplication", "gumViscositySec",
    "pastingPressure", "dryingHours", "printSpeedSpm",
  ]) {
    const value = fields[field];
    if (typeof value === "string" && value.trim() !== "") {
      rawLevers[field] = numericLevers.has(field) ? Number(value) : value;
    }
  }
  const levers = LeversSchema.safeParse(rawLevers);
  const rawItemConfirmation = {
    itemCode: fields.confirmedItemCode,
    quantity: typeof fields.confirmedQuantity === "string" ? Number(fields.confirmedQuantity) : fields.confirmedQuantity,
    ...(typeof fields.confirmedLineIndex === "string" && fields.confirmedLineIndex.trim() !== ""
      ? { lineIndex: Number(fields.confirmedLineIndex) - 1 }
      : {}),
  };
  const operatorItemConfirmation = OperatorItemConfirmationSchema.safeParse(rawItemConfirmation);
  const reviewId = fields.reviewId;
  const reviewFingerprint = fields.reviewFingerprint;
  const hasReviewReference = reviewId !== undefined || reviewFingerprint !== undefined;
  const hasReviewId = typeof reviewId === "string" && reviewId.trim() !== "";
  const hasReviewFingerprint = typeof reviewFingerprint === "string" && reviewFingerprint.trim() !== "";
  if (hasReviewReference && (!hasReviewId || !hasReviewFingerprint ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reviewId) ||
      !/^[a-f0-9]{64}$/.test(reviewFingerprint))) {
    return validationFailure([{
      field: "purchaseOrderReview",
      path: ["reviewId"],
      code: "incomplete_review_reference",
      message: "Both reviewId and reviewFingerprint are required to use the reviewed PO.",
    }], "The purchase-order review reference is invalid.");
  }
  if (hasReviewId && fields.confirmedSourceLine !== "true") {
    return validationFailure([{
      field: "confirmedSourceLine",
      path: ["confirmedSourceLine"],
      code: "confirmation_required",
      message: "Confirm the selected item's code and quantity against the displayed source PO line.",
    }], "The selected PO line has not been confirmed.");
  }
  // Without its review the planner would read the file again, outside the upload limit.
  if (upload.uploaded && !hasReviewId) {
    return validationFailure([{
      field: "purchaseOrderReview",
      path: ["reviewId"],
      code: "review_required",
      message: "Read the uploaded order and confirm its line before planning.",
    }], "The purchase-order review reference is required.");
  }
  const shift = fields.shift;
  // A blank humidity or temperature field is "missing", not 0, so the request identity refuses it.
  const conditionNumber = (value) => value === undefined || value === null ||
    (typeof value === "string" && value.trim() === "")
    ? undefined
    : typeof value === "string" ? Number(value) : value;
  const rawManualConditions = {
    runDate: fields.runDate,
    shift,
    ambientRhPct: conditionNumber(fields.ambientRhPct),
    ambientTempC: conditionNumber(fields.ambientTempC),
    paperMoisturePct: conditionNumber(fields.paperMoisturePct),
  };
  const manualConditions = ManualRunConditionsSchema.safeParse(rawManualConditions);
  const conditionsConfirmed = fields.conditionsConfirmed === "true";
  // Optional; absent means the moisture was entered. Only the example value may be planned as the example.
  const moistureSource = fields.paperMoistureSource;
  const moistureSourceValid = moistureSource === undefined || moistureSource === "confirmed" ||
    (moistureSource === "example" && manualConditions.success && manualConditions.data.paperMoisturePct === PAPER_MOISTURE_EXAMPLE_PCT);
  const issues = [
    ...(operatorFields.success ? [] : operatorFields.error.issues.map((issue) => ({
      field: issue.path.join("."),
      path: ["operatorFields", ...issue.path],
      code: issue.code,
      message: issue.message,
    }))),
    ...(levers.success ? [] : levers.error.issues.map((issue) => ({
      field: issue.path.join("."),
      path: ["levers", ...issue.path],
      code: issue.code,
      message: issue.message,
    }))),
    ...(operatorItemConfirmation.success ? [] : operatorItemConfirmation.error.issues.map((issue) => ({
      field: issue.path.join("."),
      path: ["operatorItemConfirmation", ...issue.path],
      code: issue.code,
      message: issue.message,
    }))),
    ...(shift === "DAY" || shift === "NIGHT" ? [] : [{
      field: "shift",
      path: ["shift"],
      code: "invalid_value",
      message: "Select the actual DAY or NIGHT shift.",
    }]),
    ...(manualConditions.success ? [] : manualConditions.error.issues.map((issue) => ({
      field: issue.path.join("."),
      path: ["conditions", ...issue.path],
      code: issue.code,
      message: issue.message,
    }))),
    ...(manualConditions.success
      ? ["ambientRhPct", "ambientTempC"].map((field) => typedRangeIssue(field, manualConditions.data[field])).filter(Boolean) : []),
    ...(conditionsConfirmed ? [] : [{
      field: "conditionsConfirmed",
      path: ["conditionsConfirmed"],
      code: "confirmation_required",
      message: "A supervisor must confirm or edit the manual condition values before prediction.",
    }]),
    ...(moistureSourceValid ? [] : [{
      field: "paperMoistureSource",
      path: ["paperMoistureSource"],
      code: "invalid_value",
      message: "Only the paper moisture example value can be planned as the example.",
    }]),
    // The plan index bounds both lengths; a longer value would fail after planning had been paid for.
    ...(operatorFields.data?.orderId?.length > ORDER_ID_MAX_LENGTH ? [{
      field: "orderId",
      path: ["orderId"],
      code: "too_long",
      message: `The order ID can be at most ${ORDER_ID_MAX_LENGTH} characters.`,
    }] : []),
    ...(operatorItemConfirmation.data?.itemCode.length > ITEM_CODE_MAX_LENGTH ? [{
      field: "itemCode",
      path: ["operatorItemConfirmation", "itemCode"],
      code: "too_long",
      message: `The item code can be at most ${ITEM_CODE_MAX_LENGTH} characters.`,
    }] : []),
    // Storage accepts only TEST- orders. Saying so here avoids predicting and explaining a plan that cannot be saved.
    ...(executionMode === "live-service" && operatorFields.data?.orderId && !operatorFields.data.orderId.startsWith("TEST-") ? [{
      field: "orderId",
      path: ["orderId"],
      code: "test_order_required",
      message: "Use an order ID that starts with TEST- followed by the PO number.",
    }] : []),
  ];
  if (issues.length) {
    return validationFailure(issues, "Job preparation requires confirmed order context, shift and actual machine settings.");
  }

  // Idempotency: the optional client-supplied key (the Idempotency-Key header
  // on HTTP) is bound to a fingerprint of the validated request.
  // Resubmitting the same key with different inputs returns 409 CONFLICT.
  // Without durable persistence and a shared idempotency store, the submission
  // handler returns SERVICE_UNAVAILABLE before running job preparation.
  const identity = createJobRequestIdentity({
    idempotencyKey,
    ...(lotId === undefined ? {} : { lotId }),
    fileBytes,
    operatorFields: operatorFields.data,
    operatorItemConfirmation: operatorItemConfirmation.data,
    shift,
    levers: levers.data,
    conditions: manualConditions.data,
    sourceClaims: sourceClaims(fields),
    ...(hasReviewFingerprint ? { purchaseOrderReviewFingerprint: reviewFingerprint } : {}),
  });
  if (!identity.ok) {
    // Key is present but malformed — return a validation error.
    return validationFailure(identity.error.issues ?? [], identity.error.message);
  }

  const account = isSessionPrincipal(principal);
  if (account && (lotRevisions?.enabled !== true || !lotRevisions.store)) {
    return lotFailure(503, "SERVICE_UNAVAILABLE", "Planning is unavailable until lot records are reachable.");
  }
  // Refused before the plan is counted against the caller's daily limit.
  if (account && lotId !== undefined && !accountOwnsLot(principal, lotId)) return foreignLot(principal);
  const scopedIdentity = account ? accountJobIdentity(principal, identity.identity)
    : hackathonAuth.enabled ? demoJobIdentity(principal, identity.identity) : identity.identity;
  const admitted = await admitPlan({ principal, identity: scopedIdentity, servicePorts, signal });
  if (admitted) return admitted;
  const confirmedSources = await confirmClaimedSources({
    conditions: manualConditions.data, claims: sourceClaims(fields), shift, servicePorts, now, signal,
  });
  const conditions = frozenConditions(manualConditions.data, { moistureSource, confirmedSources });
  const lot = lotRevisions?.enabled === true && (account || isDemoPrincipal(principal))
    ? await registerRevision({ lotId, identity: scopedIdentity, conditions, principal, lotRevisions, signal })
    : undefined;
  if (lot && !lot.ok) return lot;

  // Read before planning, which can outlast the review. Only a pending revision is listed.
  const due = lot?.registered.revision.status === "PENDING" ? await orderDueDate({
    ...(hasReviewId ? { reviewId, reviewFingerprint } : {}),
    ownerSessionId: principal.sessionId, servicePorts, signal,
  }) : undefined;

  // A retried revision keeps the sources it was registered with, so the lot and the card agree.
  const recorded = lot?.registered.reused ? lot.registered.revision.conditions : conditions;
  const planned = await submitJob({
    identity: scopedIdentity,
    request: {
      file: { arrayBuffer: async () => fileBytes.buffer },
      operatorFields: operatorFields.data,
      operatorItemConfirmation: operatorItemConfirmation.data,
      ...(hasReviewId ? {
        purchaseOrderReview: {
          reviewId,
          reviewFingerprint,
          confirmedSourceLine: fields.confirmedSourceLine === "true",
          ...(typeof principal?.sessionId === "string" ? { ownerSessionId: principal.sessionId } : {}),
        },
      } : {}),
      shift,
      levers: levers.data,
      manualConditions: manualConditions.data,
      conditionProvenance: recorded.filter(({ field }) => PROVENANCE_FIELDS.includes(field)),
      conditionsConfirmed,
    },
    signal,
  });
  const submissionResult = lot
    ? await finishRevision({ result: planned, lot, identity: scopedIdentity, conditions: recorded, due, lotRevisions, liveStore, signal })
    : planned;
  // A replayed request can return a job that was approved or replaced since; only a waiting draft is listed.
  // Replaying a replaced one also retires an entry an earlier failure left behind.
  if (submissionResult.revision?.status === "SUPERSEDED" && submissionResult.jobSheet) {
    await liveStore.retire(submissionResult.jobSheet.jobId);
  }
  if (submissionResult.ok && submissionResult.jobSheet?.status === "DRAFT" && submissionResult.revision?.status !== "SUPERSEDED") {
    const sheet = submissionResult.jobSheet;
    await liveStore.publish({
      lot: liveLot(sheet, "planned"),
      event: { type: "lot.planned", lotId: sheet.jobId, text: `Lot ${sheet.order?.itemCode ?? sheet.jobId} planned · ${sheet.order?.quantity ?? "?"} boxes`, actor: liveActor(principal) },
    });
    // The draft can be replaced or approved between its becoming current and its listing.
    if (lot) await correctListing({ sheet, principal, lotRevisions, liveStore, signal });
  }
  return demoMode && submissionResult.ok ? { ...submissionResult, durable: false, storageScope: "process-memory", source: "mock-demo", isRealModelPrediction: false } : submissionResult;

}
