import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { recordPhotoAccuracy } from "../tools/record-photo-accuracy.mjs";

const registry = JSON.parse(await readFile(new URL("../config/approved-photos.json", import.meta.url), "utf8"));
const generation = { settingsVersion: "settings-1", promptVersion: "photo/v1" };
const answer = (photo, patch = {}) => Response.json({
  ok: true, isRealModelPrediction: true, photoId: photo.id, photoSha256: photo.sha256, model: "model-1",
  label: photo.expectedLabel, generation, ...patch,
});
const run = (reply, options = {}) => {
  const requests = [];
  const record = recordPhotoAccuracy({
    base: "https://momentum-ai.cloud.run", cookie: "__session=abc", commit: "a".repeat(40), registry, model: "model-1", generation,
    pause: 0, now: () => new Date("2026-12-01T00:00:00Z"),
    fetchImpl: async (url, init) => {
      const photo = registry.photos.find((entry) => entry.id === JSON.parse(init.body).photoId);
      requests.push({ url: String(url), headers: init.headers, photoId: photo.id });
      return reply(photo, requests.length);
    },
    ...options,
  });
  return { record, requests };
};

test("the record counts matched, mismatched and failed calls and writes no label", async () => {
  const { record, requests } = run((photo, call) => {
    if (call === 2) return answer(photo, { label: photo.expectedLabel === "NONE" ? "WARP" : "NONE" });
    if (call === 3) return Response.json({ ok: false, error: { code: "SERVICE_UNAVAILABLE" } }, { status: 503 });
    return answer(photo);
  });
  const result = await record;
  assert.deepEqual([result.total, result.matched, result.mismatched, result.failed], [10, 8, 1, 1]);
  assert.deepEqual(result.results.map(({ photoId }) => photoId), registry.photos.map(({ id }) => id));
  assert.deepEqual(result.results[2], { photoId: registry.photos[2].id, photoSha256: registry.photos[2].sha256, outcome: "failed", errorCode: "SERVICE_UNAVAILABLE" });
  assert.equal(result.registryVersion, registry.version);
  assert.equal(result.testedCommit, "a".repeat(40));
  assert.doesNotMatch(JSON.stringify(result), /expectedLabel|"label"|CRACK|DELAM|STRENGTH|PRINT|WARP/);
  assert.equal(requests.length, 10, "a failed call is not repeated");
  assert.equal(requests[0].url, "https://momentum-ai.cloud.run/evidence/classify-photo");
  assert.equal(requests[0].headers.Origin, "https://momentum-ai.cloud.run");
});

test("a refused session writes no record", async () => {
  const { record, requests } = run(() => Response.json({ ok: false }, { status: 401 }));
  await assert.rejects(record, /refused the session/);
  assert.equal(requests.length, 1);
});

test("a revision whose photo, model or settings differ from this checkout writes no record", async () => {
  for (const patch of [{ photoSha256: "0".repeat(64) }, { model: "model-2" }, { generation: { ...generation, promptVersion: "photo/v2" } }]) {
    await assert.rejects(run((photo) => answer(photo, patch)).record, /differ from this checkout/);
  }
});

test("a short commit, a plain http address or another host is refused before any call", async () => {
  for (const options of [{ commit: "abc123" }, { base: "http://momentum-ai.cloud.run" }, { base: "https://momentum.example" }]) {
    const { record, requests } = run((photo) => answer(photo), options);
    await assert.rejects(record, TypeError);
    assert.equal(requests.length, 0);
  }
});
