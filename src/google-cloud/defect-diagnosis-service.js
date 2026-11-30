// Defect diagnosis from a photo of a bad sheet: the photo is cleaned of metadata, stored under the
// account's private prefix, and Gemini (vision) names the visible defect, how severe it looks and
// what it can see. Causes and fixes are NOT asked of Gemini; they come from our lot history.
import { createHash } from "node:crypto";
import { z } from "zod";
import { geminiUsageFailure } from "../daily-gemini-call-cap.js";
import { arcModelSettings } from "../arc-model-settings.js";
import { logModelCallFailure } from "./model-call-failure.js";
import { photoBlocked } from "./photo-blocked.js";
import { identifyPhotoMimeType, MAX_PHOTO_SIDE_PX, sanitizePhoto } from "../photo-sanitize.js";

export const DIAGNOSIS_LABELS = ["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK", "NONE"];
const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export { identifyPhotoMimeType };

const DiagnosisSchema = z.object({
  isCorrugatedBoard: z.boolean(),
  label: z.enum(DIAGNOSIS_LABELS),
  severity: z.enum(["LOW", "MEDIUM", "HIGH"]),
  visibleSigns: z.array(z.string().min(1).max(120)).max(3),
}).strict();

const responseSchema = {
  type: "OBJECT",
  properties: {
    isCorrugatedBoard: { type: "BOOLEAN" },
    label: { type: "STRING", enum: DIAGNOSIS_LABELS },
    severity: { type: "STRING", enum: ["LOW", "MEDIUM", "HIGH"] },
    visibleSigns: { type: "ARRAY", items: { type: "STRING" }, maxItems: 3 },
  },
  required: ["isCorrugatedBoard", "label", "severity", "visibleSigns"],
};

const prompt = arcModelSettings.taskPrompt("photo", "diagnosis");

// A visible sign is the only free text from the model that reaches the screen, and text drawn in a
// photo can steer it. An entry holding any of these is dropped whole, never edited.
const UNSHOWABLE = [
  /\p{N}/u,
  /[\p{C}\p{Zl}\p{Zp}]/u,
  /[/\\@]/,
  /\bwww\.|\b[\p{L}-]+\.\p{L}{2,}\b/iu,
  /[<>[\]{}*_`#|~]/,
];
const showable = (sign) => !UNSHOWABLE.some((pattern) => pattern.test(sign));

const REFUSALS = {
  unsupported: "Upload a JPEG, PNG or WebP photo up to 8 MiB.",
  structure: "This photo file could not be read. Choose another JPEG, PNG or WebP photo.",
  dimensions: `This photo is too large. Use one up to ${MAX_PHOTO_SIDE_PX} pixels on each side.`,
};
const refused = (reason) => ({ ok: false, error: { code: "VALIDATION_ERROR", message: REFUSALS[reason] } });
const unavailable = (reasonCode) => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE", ...(reasonCode ? { reasonCode } : {}), message: "The photo could not be checked. Nothing was substituted; please try again." } });

function notAdmitted(admission) {
  if (admission.code !== "PHOTO_DAILY_LIMIT_REACHED") return unavailable(admission.code);
  return { ok: false, status: 429, error: { code: admission.code, retryAfterSeconds: admission.retryAfterSeconds,
    message: "You have reached today's upload limit for photos and purchase orders. Try again after midnight IST." } };
}

// The name depends only on the account, the day and the cleaned bytes, so a retry finds its own object.
function objectName(sessionId, dayWindow, photoHash, contentType) {
  const day = `${dayWindow.slice(0, 4)}-${dayWindow.slice(4, 6)}-${dayWindow.slice(6)}`;
  const id = photoHash.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*$/, "$1-$2-$3-$4-$5");
  return `uploads/${sessionId}/${day}/${id}.${contentType.split("/")[1].replace("jpeg", "jpg")}`;
}

export function createDefectDiagnosisService({ storage, gemini, bucket, model, admit, now = () => new Date() } = {}) {
  if (!storage?.upload || !gemini?.generateJson || typeof bucket !== "string" || !bucket || typeof admit !== "function") {
    throw new TypeError("Cloud Storage, a metered Gemini client, a bucket and an upload limit are required.");
  }
  return Object.freeze({
    async diagnose({ bytes, principal, signal } = {}) {
      const photo = bytes instanceof Uint8Array ? bytes : bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : undefined;
      if (!photo || photo.byteLength === 0 || photo.byteLength > MAX_PHOTO_BYTES) return refused("unsupported");
      // Nothing is stored or charged until the file has been rebuilt and the upload admitted.
      const clean = sanitizePhoto(photo);
      if (!clean.ok) return refused(clean.reason);
      if (!principal?.sessionId) return unavailable();
      const mimeType = clean.contentType;
      try {
        const photoHash = createHash("sha256").update(clean.bytes).digest("hex");
        const admission = await admit({ principal, photoHash, signal });
        if (!admission.ok) return notAdmitted(admission);
        const name = objectName(principal.sessionId, admission.dayWindow, photoHash, mimeType);
        try {
          await storage.upload({ name, contentType: mimeType, bytes: clean.bytes, signal });
        } catch (error) {
          if (error?.code !== "CLOUD_STORAGE_OBJECT_EXISTS") throw error;
        }
        const raw = await gemini.generateJson({ role: "photo", fileUri: `gs://${bucket}/${name}`, mimeType, prompt, responseSchema, signal });
        const parsed = DiagnosisSchema.safeParse(raw);
        if (!parsed.success) return unavailable();
        const diagnosis = parsed.data;
        // The response names no storage object: no route reads an upload back.
        const result = { ok: true, source: "vertex-gemini", isRealModelPrediction: true, recognised: diagnosis.isCorrugatedBoard,
          photo: { contentType: mimeType }, model, diagnosedAt: now().toISOString(), generation: arcModelSettings.generation("photo") };
        if (!diagnosis.isCorrugatedBoard) {
          return { ...result, message: "This doesn't look like corrugated board. Take a closer photo of the affected sheet." };
        }
        return {
          ...result,
          diagnosis: { label: diagnosis.label, severity: diagnosis.severity, visibleSigns: diagnosis.visibleSigns.filter(showable) },
          note: "Visual diagnosis by Gemini. Causes and fixes come from our lot history, not from the photo.",
        };
      } catch (error) {
        if (error?.name === "AbortError") throw error;
        const failure = geminiUsageFailure(error);
        if (failure) return failure;
        const reasonCode = logModelCallFailure("defect_diagnosis_failed", error);
        return photoBlocked(reasonCode) ?? unavailable(reasonCode);
      }
    },
  });
}
