import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { registerPhotoRoutes } from "../src/photo-routes.js";

const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

function app({ signedIn = true, image } = {}) {
  const asked = [];
  const routes = new Hono();
  registerPhotoRoutes(routes, {
    requireSupervisor: async (c) => (signedIn ? undefined : c.json({ ok: false }, 401)),
    readJsonBody: async () => assert.fail("An image request has no body."),
    commandContext: () => ({ servicePorts: { getApprovedPhotoImage: async ({ photoId }) => { asked.push(photoId); return image; } } }),
    commandResponse: (c, { status = 503, ...body }) => c.json(body, status),
  });
  return { asked, get: (id) => routes.request(`/evidence/approved-photos/${id}/image`) };
}

test("an approved photo is served as a private JPEG that the browser must not reinterpret", async () => {
  const served = app({ image: { ok: true, contentType: "image/jpeg", bytes: BYTES } });
  const response = await served.get("photo-04");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.equal(response.headers.get("cache-control"), "private, max-age=3600");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), BYTES);
  assert.deepEqual(served.asked, ["photo-04"]);
});

test("signed out, no photo is read", async () => {
  const served = app({ signedIn: false });
  assert.equal((await served.get("photo-04")).status, 401);
  assert.deepEqual(served.asked, []);
});

test("an ID outside the list shape is 404 and a failed check serves no image", async () => {
  const served = app({ image: { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "The photo could not be shown." } } });
  assert.equal((await served.get("crack_001.jpg")).status, 404);
  assert.deepEqual(served.asked, []);
  const failed = await served.get("photo-01");
  assert.equal(failed.status, 503);
  assert.match(failed.headers.get("content-type"), /json/);
});
