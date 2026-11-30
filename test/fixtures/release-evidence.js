import approvedPhotos from "../../config/approved-photos.json" with { type: "json" };
import { arcModelSettings } from "../../src/arc-model-settings.js";
import { servedGeminiModel } from "../../src/google-cloud/served-gemini-model.js";

// Figures no real run or design shows, so a match can only come from these records.
export const TESTED_COMMIT = "a1".repeat(20);

const suite = (id, command, status, counts, durationMs = 1000) => ({
  id, command, status, durationMs,
  ...Object.fromEntries(["total", "passed", "failed", "skipped"].map((name, at) => [name, counts?.[at] ?? null])),
});

export const checksFile = (overrides = {}) => ({
  schemaVersion: 1, status: "recorded", testedCommit: TESTED_COMMIT, testedAt: "2026-11-30T20:00:00.000Z",
  tool: "tools/record-release-checks.mjs", nodeVersion: "v22.0.0",
  suites: [
    suite("unit", "npm test", "passed", [1203, 1201, 0, 2]),
    suite("evals_offline", "npm run eval:offline", "failed", [57, 54, 3, 0]),
    suite("browser", "npm run test:ui", "not_run", null, null),
    suite("web_build", "cd web && npm run build", "passed", null),
  ],
  ...overrides,
});

export const photoFile = (overrides = {}) => ({
  schemaVersion: 1, status: "recorded", testedCommit: TESTED_COMMIT, ranAt: "2026-11-30T20:00:00.000Z",
  tool: "tools/record-photo-accuracy.mjs", productPath: "POST /evidence/classify-photo",
  registryVersion: approvedPhotos.version, model: servedGeminiModel({}), ...arcModelSettings.generation("photo"),
  total: 10, matched: 6, mismatched: 3, failed: 1,
  results: approvedPhotos.photos.map((photo, index) => ({
    photoId: photo.id, photoSha256: "0".repeat(64),
    outcome: index < 6 ? "matched" : index < 9 ? "mismatched" : "failed",
    errorCode: index < 9 ? null : "NO_RESULT",
  })),
  ...overrides,
});

/** Snapshot dependencies for a deployment built from `commit`; a null file is a missing one. */
export const evidenceDeps = ({ commit = TESTED_COMMIT, softwareChecks = checksFile(), photoAccuracy = photoFile(), env = {} } = {}) => ({
  env: { USTAAD_RELEASE_COMMIT: commit, ...env },
  readEvidence: async (section) => {
    const file = { softwareChecks, photoAccuracy }[section];
    if (file === null) throw Object.assign(new Error("missing"), { code: "ENOENT" });
    return file;
  },
});
