import { DEFECTS, type Defect } from "../../lib/api";
import { send } from "../../lib/session";

export type Label = Defect | "NONE";

/** `GET /evidence/approved-photos`: each photo's ID, number and image route. */
export type ApprovedPhotos = { photos: { id: string; label: string; imageUrl: string }[]; provenance?: string };

/** `POST /evidence/classify-photo`: one label for one approved photo. */
export type Classification = { source: string; photoId: string; label: Label; model?: string; classifiedAt?: string };

/** `POST /evidence/diagnose-photo`: a visual diagnosis of an uploaded photo. */
export type UploadDiagnosis = {
  source: string; recognised: boolean; message?: string; note?: string;
  diagnosis?: { label: Label; severity: "LOW" | "MEDIUM" | "HIGH"; visibleSigns: string[] };
};

/** `POST /evidence/seen-before`: past lots at similar humidity where this defect was the main one. */
export type SeenBefore = { source?: string; defect?: Defect; caseCount?: number; avgRateWhenMain?: number; costWhenMain?: number };

/** `GET /conditions/weather`: the public weather record for the plant's city. */
export type Weather = { ambientRhPct: number; observedAt?: string; location?: string };

export const classifyPhoto = (photoId: string) =>
  send<Classification>("/evidence/classify-photo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ photoId }) });

export function diagnoseUpload(file: File) {
  const body = new FormData();
  body.append("file", file);
  return send<UploadDiagnosis>("/evidence/diagnose-photo", { method: "POST", body });
}

export const findSeenBefore = (defect: Defect, ambientRhPct: number) =>
  send<SeenBefore>("/evidence/seen-before", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ defect, ambientRhPct }) });

// The same limits the server applies (identifyPhotoMimeType in src/photo-sanitize.js),
// checked first so a refused file never spends a Gemini attempt. The file's first bytes decide, not
// its name or the type the browser guessed from it.
const UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
export const UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp";
export const UPLOAD_REFUSED = "Upload a JPEG, PNG or WebP photo up to 8 MiB.";

function isPhotoSignature(bytes: Uint8Array) {
  if (bytes.byteLength < 12) return false;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));
  return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
}

export async function uploadAllowed(file: File) {
  if (file.size === 0 || file.size > UPLOAD_MAX_BYTES) return false;
  try {
    return isPhotoSignature(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  } catch {
    return false;
  }
}

export const UPLOAD_UNREADABLE = "This photo file could not be read. Choose another JPEG, PNG or WebP photo.";
// Longest side of the copy that is sent. Larger photos are scaled down, which also keeps the canvas
// within what phone browsers can draw.
const UPLOAD_MAX_SIDE = 4096;

/**
 * Draws the chosen photo on a canvas and returns a new JPEG, so the file's metadata stays on the
 * device and its camera orientation is applied to the pixels. The server cleans the file again.
 */
export async function prepareUpload(file: File): Promise<File | undefined> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    // JPEG has no transparency, and unfilled pixels would turn black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.9));
    return blob && blob.size <= UPLOAD_MAX_BYTES ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : undefined;
  } catch {
    return undefined;
  }
}

export const defectName = (label: Label) => (label === "NONE" ? "No defect seen" : DEFECTS.find((d) => d.key === label)?.label ?? label);
