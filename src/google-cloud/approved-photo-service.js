import { createHash } from "node:crypto";
import { logModelCallFailure } from "./model-call-failure.js";
import { z } from "zod";
import { sanitizePhoto } from "../photo-sanitize.js";
import { geminiUsageFailure } from "../daily-gemini-call-cap.js";
import { arcModelSettings } from "../arc-model-settings.js";
import { photoBlocked } from "./photo-blocked.js";

export const PhotoClassificationRequestSchema = z.object({ photoId: z.string().regex(/^photo-\d{2}$/) }).strict();
const Label = z.enum(["WARP", "DELAM", "STRENGTH", "PRINT", "CRACK", "NONE"]);
const Result = z.object({ label: Label }).strict();
const responseSchema = { type: "OBJECT", properties: { label: { type: "STRING", enum: Label.options } }, required: ["label"] };
const prompt = arcModelSettings.taskPrompt("photo", "classification");
const unavailable = (reasonCode) => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE", ...(reasonCode ? { reasonCode } : {}), message: "The photo could not be checked. No result has been substituted." } });
const notShown = (reasonCode) => ({ ok: false, error: { code: "SERVICE_UNAVAILABLE", ...(reasonCode ? { reasonCode } : {}), message: "The photo could not be shown." } });
const PROVENANCE = "Ten owner-approved photos, shown to signed-in users with file metadata removed.";

// Listing and images need storage only. Classification is offered when a metered Gemini client is given.
export function createApprovedPhotoService({ storage, gemini, inventory, model, now = () => new Date() } = {}) {
  if (!storage?.getMetadata || !storage?.download || (gemini !== undefined && !gemini?.generateJson) || inventory?.bucket !== "prepagent-hack-data" ||
      !Array.isArray(inventory.photos) || inventory.photos.length !== 10 || new Set(inventory.photos.map(p=>p.id)).size !== 10 ||
      inventory.photos.some(p=> !/^photo-\d{2}$/.test(p.id) || !/^photos\/photos\/(?:crack|crushed|delam|good|print|warp)\/[a-z]+_\d{3}\.jpg$/.test(p.name) ||
        !/^[0-9]+$/.test(p.generation) || !/^[a-f0-9]{64}$/.test(p.sha256) || !Number.isSafeInteger(p.size) || p.size<1 || p.size>10*1024*1024)) throw new TypeError("The exact approved ten-photo registry and a storage reader are required.");
  const photos = new Map(inventory.photos.map(p=>[p.id,Object.freeze({...p})]));
  const current = (metadata,p) => metadata?.name===p.name && metadata.generation===p.generation && metadata.size===p.size && metadata.contentType==="image/jpeg";
  const verified = new Map();

  /** The approved bytes with metadata removed, or undefined when the object is not the approved one. */
  async function load(photo, signal) {
    const cached = verified.get(photo.id);
    if (cached) return cached;
    if (!current(await storage.getMetadata({name:photo.name,signal}),photo)) return undefined;
    const image = await storage.download({name:photo.name,generation:photo.generation,signal});
    if (image.contentType!=="image/jpeg" || image.bytes.byteLength!==photo.size || createHash("sha256").update(image.bytes).digest("hex")!==photo.sha256) return undefined;
    const clean = sanitizePhoto(image.bytes);
    if (!clean.ok || clean.contentType!=="image/jpeg") return undefined;
    verified.set(photo.id, clean.bytes);
    return clean.bytes;
  }

  const unknown = () => ({ ok: false, status: 404, error: { code: "NOT_FOUND", message: "The photo was not found." } });

  return Object.freeze({
    async list() {
      return { ok: true, photos: [...photos.values()].map((p,i)=>({ id:p.id,label:`Approved photo ${i+1}`,imageUrl:`/evidence/approved-photos/${p.id}/image` })), provenance: PROVENANCE };
    },
    async image({ photoId, signal } = {}) {
      const photo = photos.get(photoId);
      if (!photo) return unknown();
      try {
        const bytes = await load(photo, signal);
        return bytes ? { ok: true, contentType: "image/jpeg", bytes } : notShown();
      } catch(error) {
        if (error?.name==="AbortError") throw error;
        return notShown(logModelCallFailure("approved_photo_image_failed", error, { photoId: photo.id }));
      }
    },
    ...(gemini ? { async classify({ photoId, signal } = {}) {
      const photo = photos.get(photoId);
      if (!photo) return { ok:false,error:{code:"VALIDATION_ERROR",message:"Select an existing approved photo ID. Arbitrary image uploads and URIs are not accepted."} };
      try {
        const bytes = await load(photo, signal);
        if (!bytes) return unavailable();
        let modelUsage;
        // Sent inline: the object path names the expected label, so the model never receives it.
        const raw = await gemini.generateJson({ role:"photo",inlineData:bytes,mimeType:"image/jpeg",prompt,responseSchema,signal,onUsage:usage=>{modelUsage=usage;} });
        const result = Result.safeParse(raw);
        if (!result.success) return unavailable();
        return { ok:true,source:"vertex-gemini",isRealModelPrediction:true,photoId:photo.id,label:result.data.label,model,
          photoSha256:photo.sha256,classifiedAt:now().toISOString(),provenance:"Owner-approved real demo photo; not simulated, not a calibrated factory quality assessment.",
          ...(modelUsage ? {modelUsage} : {}),generation:arcModelSettings.generation("photo") };
      } catch(error) {
        if (error?.name==="AbortError") throw error;
        const reasonCode = logModelCallFailure("approved_photo_failed", error, { photoId: photo.id });
        return geminiUsageFailure(error) ?? photoBlocked(reasonCode) ?? unavailable(reasonCode);
      }
    } } : {}),
  });
}
