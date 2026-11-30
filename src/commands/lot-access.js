import { FirestoreRestError } from "../google-cloud/firestore-rest.js";
import { demoOwnsLot } from "../hackathon-demo-auth.js";
import { accountOwnsLot, isSessionPrincipal } from "../user-session-auth.js";
import { LotIdSchema } from "../state-schemas.js";
import { validateWith } from "./validation.js";

export function lotFailure(status, code, message, extra = {}) {
  return { ok: false, status, error: { code, message, ...extra } };
}

export const lotsUnavailable = () => lotFailure(503, "SERVICE_UNAVAILABLE", "Lot records are not available.");

export const lotNotFound = () => lotFailure(404, "LOT_NOT_FOUND", "No lot with this ID in this session.");

// A Google account is told another account's lot does not exist, so lot IDs cannot be probed.
export const foreignLot = (principal) => isSessionPrincipal(principal)
  ? lotNotFound()
  : lotFailure(403, "DEMO_SCOPE_REQUIRED", "This lot does not belong to this session.");

/**
 * Shared checks for the lot commands, in the order a caller can fix them:
 * feature on, a demo session, a well-formed lot ID, then ownership.
 */
export function checkLotAccess(lotId, { principal, lotRevisions }) {
  if (lotRevisions?.enabled !== true || typeof lotRevisions.store?.getLot !== "function") return lotsUnavailable();
  if (!principal) return lotFailure(403, "DEMO_SCOPE_REQUIRED", "A session is required for lot records.");
  const validated = validateWith(LotIdSchema, lotId, "Lot ID failed validation.");
  if (!validated.ok) return validated.failure;
  if (!demoOwnsLot(principal, validated.data) && !accountOwnsLot(principal, validated.data)) {
    return foreignLot(principal);
  }
  return { ok: true, lotId: validated.data, store: lotRevisions.store };
}

/** Fails closed: a Firestore fault is 503, never an empty or in-memory answer. */
export function lotStoreFailure(error) {
  if (error?.name === "AbortError" || !(error instanceof FirestoreRestError)) throw error;
  return lotsUnavailable();
}
