# ADR-0018: Approved photo serving and upload safety

Status: Accepted in `finals-plan.md` (30 November 2026). Open points at the end.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0010, ADR-0014. Tickets PHO-01, PHO-02.

## Context

- The list route returns IDs and "Approved photo N" only; no image is served (`src/google-cloud/approved-photo-service.js`, `list`).
- Classification sends the object URI, whose path names the label folder, for example `photos/photos/crack/crack_001.jpg` (`approved-photo-service.js`, `generateJson` call; `config/approved-photos.json`).
- Upload stores the original bytes under `defects/<date>/`, returns the `gs://` URI and returns the model's `visibleSigns` text and `confidence` unfiltered (`src/google-cloud/defect-diagnosis-service.js`).
- The Vertex client's `generateJson` accepts only a `gs://` file URI (`src/google-cloud/vertex-gemini-client.js:243-264`).
- No image library is installed (`package.json`). The bucket has no lifecycle rule and 7 days of soft delete (`data/finals-cloud-inventory.md`).

## Decision

### Approved photos

1. `GET /evidence/approved-photos` returns `{ ok: true, photos: [{ id, label, imageUrl }], provenance }`. The provenance sentence is rewritten, since images are now shown.
2. `GET /evidence/approved-photos/:photoId/image`, signed in: unknown ID 404. Check metadata (name, generation, size, type), download that generation, verify SHA-256 of the original, strip metadata, return `image/jpeg` with `Cache-Control: private, max-age=3600` and `X-Content-Type-Options: nosniff`. Any mismatch is 503 and nothing else is served. The ten stripped images may be cached in memory.
3. Classification runs the same verification and sends the stripped bytes inline. `generateJson` gains `inlineData: Uint8Array` as an alternative to `fileUri`; exactly one is required.
4. Object name, generation, folder and `expectedLabel` never appear in a response, an error or a model request.
5. Listing and images are built without the Gemini gate (`src/service-ports.js:641`); only classification needs it.

### Metadata removal (`src/photo-sanitize.js`)

Returns new bytes or a refusal. It walks the file structure; it does not decode pixels.

- JPEG: keep the segments needed to decode (including JFIF, Adobe colour marker and ICC profile); drop EXIF, XMP, IPTC, comments, other APP segments and bytes after the end marker.
- PNG: keep critical chunks and those needed for display; drop `eXIf`, text chunks, `tIME`, unknown ancillary chunks and trailing bytes.
- WebP: drop `EXIF` and `XMP` chunks, clear their flags, fix the container length.
- Reject truncated or inconsistent structure, unsupported types and oversize dimensions.

Dropping EXIF also drops orientation. Browser uploads are re-drawn on a canvas first, which applies it. The ten approved photos must be looked at after stripping.

### Upload, `POST /evidence/diagnose-photo`

Order: authenticate; same origin; size at most 8 MiB; type from the first bytes; sanitize; check `lotId` ownership (404); admit against the daily limit; store; call Gemini; validate and filter; respond. Nothing is stored or charged before sanitizing and admission succeed.

- Object: `uploads/{sessionId}/{YYYY-MM-DD}/{uuid}.{ext}`. No route reads it back.
- Admission: a transaction counter, new scope `photo_session_day`, keyed by account and the hash of the sanitized bytes so a retry of the same photo is not counted again (the pattern of `admitPlan`). Refusal is 429 `PHOTO_DAILY_LIMIT_REACHED` with `retryAfterSeconds`; counter unavailable is 503.
- Response: `{ ok, source, isRealModelPrediction, recognised, diagnosis?: { label, severity, visibleSigns }, message?, photo: { contentType }, model, diagnosedAt, note?, ambientRhPct?, pastCases?, generation }`. No URI.
- `visibleSigns`: drop any entry with a digit, URL, storage path, email address, markup or control character; show none rather than an edited sentence.
- Retention: lifecycle rule deleting `uploads/` objects at age 30 days (`config/upload-lifecycle.json`, `changes/2026-11-30-upload-retention.md`). Amended 30 November 2026; earlier text said 7 days.

## Plan points that do not fit the code

- **Retention wording (now 30 days).** With 7 days of soft delete, a deleted object stays recoverable for up to a further 7 days, and lifecycle deletion is not instant (timing UNVERIFIED). Screen text should say removed after the period only if the owner accepts that meaning. Existing `defects/` objects are not covered by an `uploads/` rule.
- **Daily limit.** The owner set 5 uploads per account per day on 30 November (environment setting `photoUploads.perSessionPerDay`; unset means uploads off).
- **Model confidence.** `diagnosis.confidence` is a Gemini-supplied number (`defect-diagnosis-service.js:75`), against the rule that Gemini never supplies a number. It is removed from the response above; `web/src/pages/photo/api.ts:15` must change with it.
- **"Verified".** Structure checks do not prove an image decodes. A bad but well-formed file can still reach Gemini and be charged.
- **Branding and people** in the ten photos: inspection NOT RUN. Display permission is the owner's statement of 30 November.

## Alternatives

- A native image library to decode and re-encode on the server: stronger, but a new native dependency before the freeze. Rejected for now.
- Signed storage URLs: exposes object names, which carry the label, and skips the checks. Rejected.
- Copy the ten photos into the repository: public repository and a second source of truth. Rejected.
- Classify uploads without storing them: smaller privacy surface; the plan keeps the stored copy. Worth the owner's consideration, since nothing reads it.

## Consequences

- Failure modes: changed or missing object, 503 for that photo; refused file, 400 without a charge; Gemini refusal or cap, the existing error with no substitute result; if upload safety is not proven by the injection and sanitize tests, uploads stay off.
- Retries: the existing wrapper retries 429 and 503 from Vertex (ADR-0012), each charged.
- Quotas and cost per day: Gemini bounded by the shared limits and cost cap; storage bounded by accounts x daily limit x 8 MiB x about 37 days (30 days of retention and 7 of soft delete; lifecycle timing UNVERIFIED); image serving is at most ten objects of about 124 to 227 KB each per instance when cached. Cost per photo call UNVERIFIED until re-measured.
- Cloud change: lifecycle rule. No new IAM role (`storage.objectAdmin` is already granted).
- Rollback: move traffic back; remove the lifecycle rule by reapplying the exported configuration. Older revisions ignore `uploads/` and the new counter documents.
