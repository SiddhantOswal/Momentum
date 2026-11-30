// The two release evidence files of ADR-0019. A figure is served only when its file was
// recorded for the commit this deployment says it was built from.
import { readFile } from "node:fs/promises";
import approvedPhotos from "../../config/approved-photos.json" with { type: "json" };
import { arcModelSettings } from "../arc-model-settings.js";
import { servedGeminiModel } from "../google-cloud/served-gemini-model.js";
import { PhotoAccuracyFileSchema, ReleaseChecksFileSchema } from "./contracts.js";

const FILES = Object.freeze({
  softwareChecks: new URL("../../config/release-checks.json", import.meta.url),
  photoAccuracy: new URL("../../config/photo-accuracy.json", import.meta.url),
});

/** The parsed JSON of one evidence file. Rejects when it is missing or not JSON. */
export const readReleaseEvidence = async (section, { signal } = {}) =>
  JSON.parse(await readFile(FILES[section], { encoding: "utf8", signal }));

const notConnected = () => ({ status: "unavailable", reason: "not_connected" });

async function recorded(section, schema, { env, read, signal }) {
  let content;
  try {
    content = await read(section, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    return undefined;
  }
  const file = schema.safeParse(content);
  return file.success && file.data.testedCommit === env?.USTAAD_RELEASE_COMMIT ? file.data : undefined;
}

export async function softwareChecks({ env, read = readReleaseEvidence, signal }) {
  const file = await recorded("softwareChecks", ReleaseChecksFileSchema, { env, read, signal });
  if (!file) return notConnected();
  const { testedCommit, testedAt, suites } = file;
  return { status: "ready", data: {
    testedCommit, testedAt,
    suites: suites.map(({ command: _command, durationMs: _durationMs, ...suite }) => suite),
  } };
}

export async function photoAccuracy({ env, read = readReleaseEvidence, signal }) {
  const file = await recorded("photoAccuracy", PhotoAccuracyFileSchema, { env, read, signal });
  const { settingsVersion, promptVersion } = arcModelSettings.generation("photo");
  // A score belongs to the photos, model and instructions it was run with.
  if (!file || file.registryVersion !== approvedPhotos.version || file.model !== servedGeminiModel(env) ||
      file.settingsVersion !== settingsVersion || file.promptVersion !== promptVersion) return notConnected();
  const { testedCommit, ranAt, model, total, matched, mismatched, failed } = file;
  return { status: "ready", data: { testedCommit, ranAt, model, total, matched, mismatched, failed } };
}
