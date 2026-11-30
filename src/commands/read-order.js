import { createHash } from "node:crypto";
import { OrderOperatorFieldsSchema } from "../schemas.js";
import { liveActor } from "./live-events.js";
import { readPurchaseOrderUpload } from "./purchase-order-upload.js";
import { validationFailure } from "./validation.js";

const refused = (status, code, message, extra = {}) => ({ ok: false, status, error: { code, message, ...extra } });

/** Counts an uploaded order against the account's daily limit before it is stored or read. */
async function admitUploadedOrder({ fileBytes }, { orderId }, { principal, signal, servicePorts, executionMode }) {
  if (!principal?.sessionId) return refused(401, "DEMO_SESSION_REQUIRED", "Sign in to upload an order.");
  // Checked first, so an order that could never be planned does not use up an upload.
  if (executionMode === "live-service" && !orderId?.startsWith("TEST-")) {
    return validationFailure([{
      field: "orderId",
      path: ["operatorFields", "orderId"],
      code: "test_order_required",
      message: "Enter an order ID that starts with TEST- followed by the PO number.",
    }], "Operator-supplied order context is invalid.");
  }
  // Marked as an order, so a photo already counted today is not taken for it.
  const photoHash = createHash("sha256").update("purchase-order\n").update(fileBytes).digest("hex");
  const admission = await servicePorts.orderUpload.admit({ principal, photoHash, signal });
  if (admission.ok) return admission;
  if (admission.code !== "PHOTO_DAILY_LIMIT_REACHED") {
    return refused(503, "SERVICE_UNAVAILABLE", "The upload could not be counted, so the order was not read. Try again.");
  }
  return refused(429, admission.code, "You have reached today's upload limit for photos and purchase orders. Try again after midnight IST.",
    { retryAfterSeconds: admission.retryAfterSeconds });
}

/**
 * Reads one purchase order into a review record. `fields` holds the upload
 * as multipart fields: `file`, optional `orderId`, `paperType`,
 * `paperSupplier` and a zero-based `selectedLineIndex`. `reviewId` is set
 * only by Arc, derived from its step's effect key, so a resumed step finds
 * the review it already stored; a client never chooses it.
 */
export async function readOrder({ fields = {}, reviewId } = {}, {
  principal,
  signal,
  servicePorts,
  liveStore,
  executionMode,
  purchaseOrderPolicy,
}) {
  const upload = await readPurchaseOrderUpload(fields.file, {
    invalidMessage: "Purchase order upload is invalid.",
    executionMode,
    purchaseOrderPolicy,
    uploadsOpen: Boolean(servicePorts?.orderUpload),
  });
  if (!upload.ok) return upload;

  const rawOperatorFields = {};
  for (const field of ["orderId", "paperType", "paperSupplier"]) {
    const value = fields[field];
    if (value === undefined || value === "") continue;
    rawOperatorFields[field] = value;
  }
  const operatorFields = OrderOperatorFieldsSchema.safeParse(rawOperatorFields);
  if (!operatorFields.success) {
    return validationFailure(operatorFields.error.issues.map((issue) => ({
      field: issue.path.join(".") || "operatorFields",
      path: ["operatorFields", ...issue.path],
      code: issue.code,
      message: issue.message,
    })), "Operator-supplied order context is invalid.");
  }

  const rawLineIndex = fields.selectedLineIndex;
  const selectedLineIndex = rawLineIndex === undefined || rawLineIndex === ""
    ? undefined
    : Number(rawLineIndex);
  if (selectedLineIndex !== undefined &&
      (!Number.isSafeInteger(selectedLineIndex) || selectedLineIndex < 0)) {
    return validationFailure([{
      field: "selectedLineIndex",
      path: ["selectedLineIndex"],
      code: "invalid_value",
      message: "selectedLineIndex must be a non-negative PO line number.",
    }], "Purchase order line selection is invalid.");
  }

  let storage;
  if (upload.uploaded) {
    const admitted = await admitUploadedOrder(upload, operatorFields.data, { principal, signal, servicePorts, executionMode });
    if (!admitted.ok) return admitted;
    storage = { accountId: principal.sessionId, dayWindow: admitted.dayWindow };
  }

  const extraction = await servicePorts.extractOrderForReview({
    file: upload.file,
    operatorFields: operatorFields.data,
    ...(storage === undefined ? {} : { upload: storage }),
    ...(selectedLineIndex === undefined ? {} : { selectedLineIndex }),
    ...(typeof principal?.sessionId === "string" ? { ownerSessionId: principal.sessionId } : {}),
    ...(reviewId === undefined ? {} : { reviewId }),
    signal,
  });
  if (extraction?.ok && Array.isArray(extraction.lines)) {
    const lines = extraction.lines.length;
    const order = operatorFields.data.orderId ? `Order ${operatorFields.data.orderId}` : "An order";
    const readBy = extraction.source === "vertex-gemini" && extraction.isRealModelPrediction === true
      ? "read by Gemini"
      : "read · Sample output, no model call";
    await liveStore.publish({ event: { type: "order.read", text: `${order} ${readBy} · ${lines} line${lines === 1 ? "" : "s"}`, actor: liveActor(principal) } });
  }
  return extraction;
}
