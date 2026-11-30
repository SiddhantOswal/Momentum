import {
  classifyApprovedPhoto, diagnoseUploadedPhoto, listApprovedPhotos, readApprovedPhotoImage,
} from "./commands/photos.js";
import { validationFailure } from "./commands/validation.js";

/** The photo routes under /evidence. Every one needs a signed-in session. */
export function registerPhotoRoutes(app, { requireSupervisor, readJsonBody, commandContext, commandResponse }) {
  app.post("/evidence/diagnose-photo", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    let form;
    try { form = await c.req.parseBody(); } catch {
      return c.json(validationFailure([{ field: "body", path: [], code: "invalid_multipart", message: "Send the photo as a multipart upload." }], "Photo upload is invalid."), 400);
    }
    return commandResponse(c, await diagnoseUploadedPhoto({ fields: form }, commandContext(c)));
  });

  app.get("/evidence/approved-photos", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    return commandResponse(c, await listApprovedPhotos({}, commandContext(c)));
  });

  app.get("/evidence/approved-photos/:photoId/image", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const result = await readApprovedPhotoImage({ photoId: c.req.param("photoId") }, commandContext(c));
    if (!result.ok) return commandResponse(c, result);
    return c.body(result.bytes, 200, {
      "Content-Type": result.contentType,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
  });

  app.post("/evidence/classify-photo", async (c) => {
    const authorizationFailure = await requireSupervisor(c);
    if (authorizationFailure) return authorizationFailure;
    const request = await readJsonBody(c);
    if (!request.ok) return request.response;
    return commandResponse(c, await classifyApprovedPhoto(request.body, commandContext(c)));
  });
}
