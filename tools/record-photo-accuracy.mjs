// Classifies the ten approved photos on a deployed revision and writes config/photo-accuracy.json (ADR-0019).
// Usage: BASE=https://... node tools/record-photo-accuracy.mjs --cookie-file <path> --commit <deployed commit> [--replace]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { arcModelSettings } from "../src/arc-model-settings.js";
import { checkedBase, readSessionCookie } from "./release-preflight.mjs";

const OUTPUT = new URL("../config/photo-accuracy.json", import.meta.url);
const TOOL = "tools/record-photo-accuracy.mjs";
// Ten calls have to stay under the per-minute Gemini limit of one account.
const PAUSE_MS = 11_000;
const TIMEOUT_MS = 90_000;
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

export async function recordPhotoAccuracy({
  base, cookie, commit, registry, model, generation, fetchImpl = fetch, pause = PAUSE_MS, now = () => new Date(),
}) {
  // The session cookie goes only to this project's own hosts.
  const url = new URL("/evidence/classify-photo", checkedBase(base));
  if (!/^[0-9a-f]{40}$/.test(commit ?? "")) throw new TypeError("--commit takes the full 40 character commit that is deployed.");
  if (registry.photos.length !== 10) throw new TypeError("The photo registry must list ten photos.");
  const results = [];
  for (const [index, photo] of registry.photos.entries()) {
    if (index > 0) await new Promise((resolve) => setTimeout(resolve, pause));
    let status;
    let body;
    try {
      const response = await fetchImpl(url, {
        method: "POST", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { Cookie: cookie, Origin: url.origin, "Content-Type": "application/json" },
        body: JSON.stringify({ photoId: photo.id }),
      });
      status = response.status;
      body = await response.json();
    } catch {
      body = undefined;
    }
    // A sign-in or origin refusal says nothing about the model, so nothing is recorded.
    if (status === 401 || status === 403) throw new Error(`The revision refused the session (${status}). Nothing was written.`);
    // A missing route or a page that is not JSON means the product was never asked.
    if (index === 0 && (status === 404 || (status !== undefined && body === undefined))) {
      throw new Error("The photo route did not answer. Nothing was written.");
    }
    const answered = status === 200 && body?.ok === true && body.isRealModelPrediction === true;
    if (answered && (body.photoId !== photo.id || body.photoSha256 !== photo.sha256 || body.model !== model ||
        body.generation?.settingsVersion !== generation.settingsVersion || body.generation?.promptVersion !== generation.promptVersion)) {
      throw new Error(`${photo.id}: the revision's photo, model or settings differ from this checkout. Nothing was written.`);
    }
    const outcome = !answered ? "failed" : body.label === photo.expectedLabel ? "matched" : "mismatched";
    const code = body?.error?.code;
    results.push({
      photoId: photo.id, photoSha256: photo.sha256, outcome,
      errorCode: outcome !== "failed" ? null : ERROR_CODE.test(code ?? "") ? code : "NO_RESULT",
    });
  }
  const count = (outcome) => results.filter((result) => result.outcome === outcome).length;
  return {
    schemaVersion: 1, status: "recorded", testedCommit: commit, ranAt: now().toISOString(), tool: TOOL,
    productPath: "POST /evidence/classify-photo", registryVersion: registry.version, model, ...generation,
    total: 10, matched: count("matched"), mismatched: count("mismatched"), failed: count("failed"), results,
  };
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv, options: { "cookie-file": { type: "string" }, commit: { type: "string" }, replace: { type: "boolean" } },
  });
  if (!process.env.BASE) throw new TypeError("Set BASE to the URL of the revision.");
  if (!values["cookie-file"]) throw new TypeError("--cookie-file is required.");
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (values.commit !== head) throw new Error("Check out the deployed commit first: --commit must equal HEAD.");
  const previous = JSON.parse(readFileSync(OUTPUT, "utf8"));
  if (previous.status === "recorded" && !values.replace) {
    throw new Error("A run is already recorded. Keep a copy with the release record, then pass --replace.");
  }
  const record = await recordPhotoAccuracy({
    base: process.env.BASE,
    cookie: readSessionCookie(values["cookie-file"]),
    commit: values.commit,
    registry: JSON.parse(readFileSync(new URL("../config/approved-photos.json", import.meta.url), "utf8")),
    model: arcModelSettings.roles.photo.model,
    generation: arcModelSettings.generation("photo"),
  });
  writeFileSync(OUTPUT, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`matched ${record.matched}, mismatched ${record.mismatched}, failed ${record.failed} of ${record.total}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`record-photo-accuracy: ${error.message}`);
    process.exitCode = 1;
  });
}
