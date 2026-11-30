import { createHash } from "node:crypto";
import { sanitizePhoto } from "../photo-sanitize.js";
import { isApprovedSyntheticPurchaseOrder } from "../synthetic-po-allowlist.js";
import { safeReasonCode } from "./model-call-failure.js";
import {
  OrderExtractionInputSchema,
  OrderOperatorFieldsSchema,
  PurchaseOrderLineExtractionSchema,
  PurchaseOrderDocumentSchema,
  PURCHASE_ORDER_FIELDS,
} from "../schemas.js";
import { BigQueryReadError } from "./bigquery-read-client.js";
import { CloudStorageError } from "./storage-client.js";
import { VertexGeminiError } from "./vertex-gemini-client.js";
import { identifyPurchaseOrderMimeType, MAX_PURCHASE_ORDER_BYTES } from "../purchase-order-file.js";
import { geminiUsageFailure } from "../daily-gemini-call-cap.js";
import { arcModelSettings } from "../arc-model-settings.js";

const orderResponseSchema = Object.freeze({
  type: "OBJECT",
  properties: {
    poNumber: { type: "STRING" },
    buyer: { type: "STRING" },
    deliveryDate: { type: "STRING" },
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          itemCode: { type: "STRING" },
          quantity: { type: "INTEGER" },
          sourcePage: { type: "INTEGER" },
        },
      },
    },
  },
});

const EXTRACTION_PROMPT = arcModelSettings.taskPrompt("extraction");
const DOCUMENT_FIELDS = ["poNumber", "buyer", "deliveryDate"];

function normalizeExtraction(value) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some((key) => !["poNumber", "buyer", "deliveryDate", "lines"].includes(key)) ||
      !Array.isArray(value.lines) || value.lines.length < 1 || value.lines.length > 100) {
    return undefined;
  }

  const document = {};
  const documentMissingFields = [];
  for (const field of DOCUMENT_FIELDS) {
    if (value[field] === undefined) {
      documentMissingFields.push(field);
      continue;
    }
    const parsed = PurchaseOrderDocumentSchema.shape[field].safeParse(value[field]);
    if (parsed.success) document[field] = parsed.data;
    else documentMissingFields.push(field);
  }

  const lines = value.lines.map((rawLine) => {
    if (!rawLine || typeof rawLine !== "object" || Array.isArray(rawLine) ||
        Object.keys(rawLine).some((key) => !["itemCode", "quantity", "sourcePage"].includes(key))) {
      return { validationIssues: ["LINE_INVALID"] };
    }
    const normalized = {};
    const validationIssues = [];
    for (const [field, issue] of [
      ["itemCode", "ITEM_CODE_INVALID"],
      ["quantity", "QUANTITY_INVALID"],
      ["sourcePage", "SOURCE_PAGE_INVALID"],
    ]) {
      if (!Object.hasOwn(rawLine, field) || rawLine[field] === undefined) continue;
      const parsed = PurchaseOrderLineExtractionSchema.shape[field].safeParse(rawLine[field]);
      if (parsed.success) normalized[field] = parsed.data;
      else validationIssues.push(issue);
    }
    if (normalized.sourcePage === undefined &&
        !validationIssues.includes("SOURCE_PAGE_INVALID")) {
      validationIssues.push("SOURCE_PAGE_MISSING");
    }
    return { ...normalized, validationIssues };
  });

  return {
    ...document,
    lines,
    documentMissingFields,
  };
}

function unavailable(stage, reasonCode = "INTEGRATION_ERROR") {
  return {
    ok: false,
    error: {
      code: "SERVICE_UNAVAILABLE",
      reasonCode,
      message: `Purchase-order ${stage} failed (${reasonCode}); no extraction result was accepted.`,
    },
  };
}

// Uploads sit under uploads/, which the bucket deletes after 30 days. The name depends only on the
// account, the day and the content, so a refused or repeated upload writes no further object.
function uploadObjectName({ accountId, dayWindow }, bytes, extension) {
  const day = `${dayWindow.slice(0, 4)}-${dayWindow.slice(4, 6)}-${dayWindow.slice(6)}`;
  const id = createHash("sha256").update(bytes).digest("hex").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
  return `uploads/${accountId}/${day}/${id}${extension}`;
}

function safeErrorType(error) {
  return typeof error?.name === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(error.name)
    ? error.name
    : "Error";
}

function safeValidationIssues(error) {
  if (!Array.isArray(error?.issues)) return undefined;
  return error.issues.slice(0, 8).map((issue) => ({
    path: Array.isArray(issue.path)
      ? issue.path.map((segment) => typeof segment === "number"
        ? segment
        : typeof segment === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(segment)
          ? segment
          : "field")
      : [],
    code: typeof issue.code === "string" && /^[a-z_]{1,48}$/.test(issue.code)
      ? issue.code
      : "invalid",
  }));
}

export function createPdfOrderExtractionService({ storage, gemini, itemCatalog, bucket, allowTestOrderNamespace = false } = {}) {
  if (!storage || typeof storage.upload !== "function" || typeof storage.delete !== "function" ||
      typeof storage.createObjectName !== "function" ||
      !gemini || typeof gemini.generateJson !== "function" ||
      !itemCatalog || (typeof itemCatalog.resolveOrderLine !== "function" &&
        typeof itemCatalog.getOrderProfile !== "function")) {
    throw new TypeError("Cloud Storage, Vertex Gemini, and item catalog services are required.");
  }

  return async ({
    file,
    operatorFields = {},
    selectedLineIndex,
    confirmedItemCode,
    upload,
    signal,
  } = {}) => {
    if (!file || typeof file.arrayBuffer !== "function" ||
        !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_PURCHASE_ORDER_BYTES) {
      return {
        ok: false,
        error: { code: "VALIDATION_ERROR", message: "A PDF or JPEG purchase order between 1 byte and 10 MiB is required." },
      };
    }

    const parsedOperatorFields = OrderOperatorFieldsSchema.safeParse(operatorFields);
    if (!parsedOperatorFields.success) {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Operator-supplied order context is invalid.",
          issues: parsedOperatorFields.error.issues.map((issue) => ({
            field: issue.path.join(".") || "operatorFields",
            path: ["operatorFields", ...issue.path],
            code: issue.code,
            message: issue.message,
          })),
        },
      };
    }

    let objectName;
    let uploaded;
    const discardUpload = async () => {
      // An account's own upload is kept until the bucket deletes it: removing it would let the next try store it again.
      if (upload !== undefined || !objectName || !uploaded) return undefined;
      try {
        await storage.delete({
          name: objectName,
          ...(uploaded.generation === undefined ? {} : { generation: uploaded.generation }),
        });
        uploaded = undefined;
        return undefined;
      } catch (error) {
        return safeReasonCode(error);
      }
    };

    try {
      let modelUsage;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mimeType = identifyPurchaseOrderMimeType(file, bytes);
      if (!mimeType) {
        return {
          ok: false,
          error: { code: "VALIDATION_ERROR", message: "The purchase order must be a valid PDF or JPEG image." },
        };
      }
      const extension = mimeType === "application/pdf" ? ".pdf" : ".jpg";
      let document = bytes;
      // A photographed order is rebuilt without its location, camera details and comments before it leaves.
      if (upload !== undefined && mimeType === "image/jpeg") {
        const clean = sanitizePhoto(bytes);
        if (!clean.ok) {
          return {
            ok: false,
            status: 400,
            error: { code: "VALIDATION_ERROR", message: "This photo could not be read safely. Take it again, or upload a PDF." },
          };
        }
        document = clean.bytes;
      }
      objectName = upload === undefined
        ? storage.createObjectName("orders", extension)
        : uploadObjectName(upload, document, extension);
      try {
        uploaded = await storage.upload({
          name: objectName,
          contentType: mimeType,
          bytes: document,
          signal,
        });
      } catch (error) {
        if (upload === undefined || error?.code !== "CLOUD_STORAGE_OBJECT_EXISTS") throw error;
        uploaded = { gcsUri: `gs://${bucket}/${objectName}` };
      }
      if (typeof uploaded?.gcsUri !== "string" || uploaded.gcsUri.length === 0) {
        throw new CloudStorageError("CLOUD_STORAGE_INVALID_UPLOAD", "Cloud Storage returned an invalid upload result.");
      }
      const extracted = await gemini.generateJson({
        role: "extraction",
        fileUri: uploaded.gcsUri,
        mimeType,
        prompt: EXTRACTION_PROMPT,
        responseSchema: orderResponseSchema,
        signal,
        onUsage: (usage) => { modelUsage = usage; },
      });
      const normalized = normalizeExtraction(extracted);
      if (!normalized) {
        const cleanupFailure = await discardUpload();
        return cleanupFailure
          ? unavailable("temporary document cleanup", cleanupFailure)
          : unavailable("Gemini result validation", "EXTRACTION_CONTRACT_MISMATCH");
      }
      if (normalized.poNumber && parsedOperatorFields.data.orderId &&
          normalized.poNumber !== parsedOperatorFields.data.orderId &&
          !(allowTestOrderNamespace === true && (upload !== undefined || isApprovedSyntheticPurchaseOrder(bytes)) &&
            parsedOperatorFields.data.orderId === `TEST-${normalized.poNumber}`)) {
        const validationFailure = {
          ok: false,
          error: {
            code: "VALIDATION_ERROR",
            message: "The operator-confirmed order ID does not match the purchase-order number.",
            issues: [{
              field: "orderId",
              path: ["operatorFields", "orderId"],
              code: "purchase_order_mismatch",
              message: "Confirm the order ID against the extracted purchase-order number.",
            }],
          },
        };
        const cleanupFailure = await discardUpload();
        return cleanupFailure
          ? unavailable("temporary document cleanup", cleanupFailure)
          : validationFailure;
      }

      const selectedIndex = selectedLineIndex === undefined && normalized.lines.length === 1
        ? 0
        : selectedLineIndex;
      if (selectedIndex !== undefined &&
          (!Number.isSafeInteger(selectedIndex) || selectedIndex < 0 ||
           selectedIndex >= normalized.lines.length)) {
        const cleanupFailure = await discardUpload();
        return cleanupFailure
          ? unavailable("temporary document cleanup", cleanupFailure)
          : {
            ok: false,
            error: {
              code: "VALIDATION_ERROR",
              message: "The selected purchase-order line does not exist.",
              issues: [{
                field: "lineIndex",
                path: ["selectedLineIndex"],
                code: "line_index_out_of_range",
                message: "Select a line from the extracted purchase order.",
              }],
            },
          };
      }

      const lines = [];
      for (const [lineIndex, extractedLine] of normalized.lines.entries()) {
        let resolution = extractedLine.itemCode
          ? typeof itemCatalog.resolveOrderLine === "function"
            ? await itemCatalog.resolveOrderLine({
              itemCode: extractedLine.itemCode,
              ...(extractedLine.quantity === undefined ? {} : { quantity: extractedLine.quantity }),
              ...(selectedIndex === lineIndex && confirmedItemCode !== undefined
                ? { selectedItemCode: confirmedItemCode }
                : {}),
              signal,
            })
            : await (async () => {
              const profile = await itemCatalog.getOrderProfile({
                itemCode: extractedLine.itemCode,
                ...(extractedLine.quantity === undefined ? {} : { quantity: extractedLine.quantity }),
                signal,
              });
              return profile
                ? { status: "MATCHED", candidates: [], resolvedItemCode: extractedLine.itemCode, orderProfile: profile }
                : { status: "UNKNOWN_CODE", candidates: [] };
            })()
          : { status: "MISSING_ITEM_CODE", candidates: [] };

        if (!Array.isArray(resolution?.candidates) ||
            !["MATCHED", "AMBIGUOUS", "UNKNOWN_CODE", "MISSING_ITEM_CODE"].includes(resolution?.status)) {
          throw new TypeError("Item catalog returned an invalid line-resolution result.");
        }
        const status = extractedLine.validationIssues.length > 0
          ? "MALFORMED"
          : extractedLine.itemCode === undefined
            ? "MISSING_ITEM_CODE"
            : extractedLine.quantity === undefined
              ? "MISSING_QTY"
              : resolution.status;
        const catalogProfile = resolution.orderProfile ?? (
          resolution.status === "MATCHED" && resolution.resolvedItemCode
            ? await itemCatalog.getOrderProfile?.({
              itemCode: resolution.resolvedItemCode,
              ...(extractedLine.quantity === undefined ? {} : { quantity: extractedLine.quantity }),
              signal,
            })
            : undefined
        );
        const validatedProfile = catalogProfile
          ? OrderExtractionInputSchema.safeParse({
            ...catalogProfile,
            itemCode: resolution.resolvedItemCode ?? catalogProfile.itemCode ?? extractedLine.itemCode,
            ...(extractedLine.quantity === undefined ? {} : { quantity: extractedLine.quantity }),
            ...parsedOperatorFields.data,
          })
          : undefined;
        if (validatedProfile && !validatedProfile.success) {
          const cleanupFailure = await discardUpload();
          return cleanupFailure
            ? unavailable("temporary document cleanup", cleanupFailure)
            : unavailable("item catalog result validation", "ITEM_PROFILE_CONTRACT_MISMATCH");
        }
        lines.push({
          lineIndex,
          ...(extractedLine.sourcePage === undefined ? {} : { sourcePage: extractedLine.sourcePage }),
          ...(extractedLine.itemCode === undefined ? {} : { extractedItemCode: extractedLine.itemCode }),
          ...(extractedLine.quantity === undefined ? {} : { quantity: extractedLine.quantity }),
          status,
          ...(extractedLine.itemCode === undefined ? {} : { catalogStatus: resolution.status }),
          ...(extractedLine.validationIssues.length === 0
            ? {}
            : { validationIssues: extractedLine.validationIssues }),
          candidates: resolution.candidates,
          ...(resolution.resolvedItemCode === undefined ? {} : { resolvedItemCode: resolution.resolvedItemCode }),
          ...(validatedProfile?.success ? { orderProfile: validatedProfile.data } : {}),
        });
      }

      const selectedLine = selectedIndex === undefined ? undefined : lines[selectedIndex];
      const orderProfile = selectedLine?.orderProfile;
      const missingFields = orderProfile
        ? PURCHASE_ORDER_FIELDS.filter((field) => orderProfile[field] === undefined)
        : [];
      const purchaseOrderDocument = PurchaseOrderDocumentSchema.parse({
        ...(normalized.poNumber === undefined ? {} : { poNumber: normalized.poNumber }),
        ...(normalized.buyer === undefined ? {} : { buyer: normalized.buyer }),
        ...(normalized.deliveryDate === undefined ? {} : { deliveryDate: normalized.deliveryDate }),
      });
      const documentMissingFields = normalized.documentMissingFields;
      const lineSelectionRequired = lines.length > 1 && selectedIndex === undefined;
      const needsClarification = missingFields.length > 0 || documentMissingFields.length > 0 || lineSelectionRequired ||
        lines.some((line) => line.status !== "MATCHED");
      return {
        ok: true,
        agent: "extractOrder",
        source: "vertex-gemini",
        isRealModelPrediction: true,
        ...(orderProfile === undefined ? {} : { orderProfile }),
        purchaseOrderDocument,
        documentMissingFields,
        lines,
        ...(selectedIndex === undefined ? {} : { selectedLineIndex: selectedIndex }),
        lineSelectionRequired,
        missingFields,
        needsClarification,
        ...(upload === undefined ? { sourceDocumentUri: uploaded.gcsUri } : {}),
        operatorProvidedFields: Object.keys(parsedOperatorFields.data),
        ...(modelUsage === undefined ? {} : { modelUsage }),
        generation: arcModelSettings.generation("extraction"),
      };
    } catch (error) {
      const cleanupFailure = await discardUpload();
      if (error?.name === "AbortError") {
        if (cleanupFailure) {
          console.error(JSON.stringify({
            event: "order_extraction_cleanup_failed",
            code: cleanupFailure,
          }));
        }
        throw error;
      }
      const stage = error instanceof CloudStorageError ? "Cloud Storage"
        : error instanceof VertexGeminiError ? "Vertex AI"
          : error instanceof BigQueryReadError ? "item catalog"
            : "extraction";
      console.error(JSON.stringify({
        event: "order_extraction_failed",
        stage,
        code: safeReasonCode(error),
        errorType: safeErrorType(error),
        ...(safeValidationIssues(error) === undefined
          ? {}
          : { validationIssues: safeValidationIssues(error) }),
        ...(cleanupFailure ? { cleanupFailure } : {}),
      }));
      if (!cleanupFailure) return geminiUsageFailure(error) ?? unavailable(stage, safeReasonCode(error));
      const failed = unavailable("temporary document cleanup", cleanupFailure);
      // Arc words the step from the reason code, and a Gemini failure stays the cause.
      if (error instanceof VertexGeminiError) failed.error.reasonCode = safeReasonCode(error);
      return failed;
    }
  };
}

export const orderExtractionResponseSchema = orderResponseSchema;
