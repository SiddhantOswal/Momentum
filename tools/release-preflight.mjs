// Read-only preflight of a revision, before it gets traffic and before the pitch slot. It sends GET
// requests only and calls no Gemini model. The signed-in Insights read can start a BigQuery query.
//
// Usage: BASE=https://<url> node tools/release-preflight.mjs [options]
//   --cookie-file <path>   value of the __Host-momentum-session cookie, in a file outside any
//                          repository with mode 600. Without it, or if a public check fails, the
//                          signed-in checks are NOT RUN.
//   --budget               read today's budget-v2 counters from Firestore with the gcloud login
//   --limits-file <path>   the revision's GEMINI_BUDGET_LIMITS JSON, to report what is left
//   --require-lot          the account must have a latest plan and an approved job card
//   --expect-off <a,b>     integrations that are meant to be off
//   --order-upload on|off  expected state of order upload (default on)
//   --require-all          exit 2 if any check is NOT RUN
//   --out <dir>            also write the results to <dir>/preflight.json
// Exit code: 1 if any check failed, 2 under --require-all with a check not run, otherwise 0.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { istWindows, readGeminiBudgetConfig } from "../src/gemini-budget-config.js";
import { InsightsPageResponseSchema } from "../src/insights/contracts.js";
import { sanitizePhoto } from "../src/photo-sanitize.js";
import { budgetCounterId } from "../src/state-schemas.js";
import { SESSION_COOKIE } from "../src/user-session-auth.js";

export const FIRESTORE_DOCUMENTS = "https://firestore.googleapis.com/v1/projects/prepagent-hack/databases/(default)/documents";

// getInsights has no live adapter. Feedback writes are not part of the finals flag set.
export const REQUIRED_INTEGRATIONS = Object.freeze([
  "extractOrder", "currentConditions", "predictRisk", "optimizeRisk", "findSimilarRuns", "findSeenBefore",
  "explainRisk", "explainAttribution", "prepareJob", "createDraftJobSheet", "getStoredJobSheet", "approveJob",
  "getJobCard", "getImpactSummary", "queryMetric", "queryMonthlyHistory", "queryPlannedLots",
  "getApprovedPhotos", "getApprovedPhotoImage", "classifyApprovedPhoto", "diagnoseDefectPhoto",
]);

// The session cookie is sent only to these: the public origin, and the Cloud Run URLs and tag URLs of
// service `momentum` in project prepagent-hack.
const PUBLIC_HOST = "momentum-ai.cloud.run";
const SERVICE_HOST = /^(?:[a-z0-9-]+---)?momentum-(?:26mwt2n7ba-el\.a|514663464609\.asia-south1)\.run\.app$/;
const PUBLIC_CHECKS = ["health", "public status", "sign-in configuration", "sign-in page", "signed-out refusals"];

const PUBLIC_STATUS_ONLY = ["runtimeAvailability", "integrations", "unconfiguredIntegrations"];
const PHOTO_IDS = Array.from({ length: 10 }, (_, index) => `photo-${String(index + 1).padStart(2, "0")}`);
const TIMEOUT_MS = 30_000;

const SIGNED_IN_CHECKS = ["session", "status flags", "model versions", "Gemini calls left for this account", "insights page", "approved photos"];

/** A message that is safe to print: it never carries a request header or a response body. */
class CheckFailed extends Error {}
const expect = (condition, message) => {
  if (!condition) throw new CheckFailed(message);
};

function insideRepository(path) {
  for (let directory = dirname(path); ; directory = dirname(directory)) {
    if (existsSync(join(directory, ".git"))) return true;
    if (directory === dirname(directory)) return false;
  }
}

/** The Cookie header from a file. Errors describe the file and never quote its content. */
export function readSessionCookie(path) {
  let real;
  try {
    real = realpathSync(path);
  } catch {
    throw new CheckFailed("The cookie file cannot be opened.");
  }
  expect(!insideRepository(real), "The cookie file is inside a git repository. Move it outside.");
  const stats = statSync(real);
  expect(stats.isFile() && stats.size <= 16384, "The cookie file must be a regular file of at most 16 KiB.");
  expect(process.platform === "win32" || (stats.mode & 0o077) === 0, "Other users can read the cookie file. Run chmod 600 on it.");
  let value = readFileSync(real, "utf8").trim();
  if (value.startsWith(`${SESSION_COOKIE}=`)) value = value.slice(SESSION_COOKIE.length + 1);
  // fetch quotes a malformed header value in its error, so the value is checked before it is used.
  expect(/^[A-Za-z0-9._-]+$/.test(value), `The cookie file must hold only the value of ${SESSION_COOKIE}.`);
  return `${SESSION_COOKIE}=${value}`;
}

export function checkedBase(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw new TypeError("BASE must be a URL.");
  }
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new TypeError("BASE must use https, or http on this machine.");
  }
  const deployed = url.port === "" && (url.hostname === PUBLIC_HOST || SERVICE_HOST.test(url.hostname));
  if (!loopback && !deployed) {
    throw new TypeError(`BASE must be https://${PUBLIC_HOST}, a run.app URL of this project's momentum service, or this machine.`);
  }
  return url.origin;
}

export async function runPreflight({
  base, cookieFile, budgetToken, limits, requireLot = false, expectOff = [], orderUpload = "on",
  fetchImpl = fetch, firestoreUrl = FIRESTORE_DOCUMENTS, now = Date.now,
}) {
  const origin = checkedBase(base);
  const results = [];
  const record = (status, name, detail) => results.push({ status, name, detail });
  async function check(name, work) {
    try {
      record("PASS", name, (await work()) ?? "");
      return true;
    } catch (error) {
      // Anything unexpected is reported by type only, because its message could quote a request.
      record("FAIL", name, error instanceof CheckFailed ? error.message : `request or response error (${error?.name ?? "unknown"})`);
      return false;
    }
  }
  let cookie;
  const get = (path, { signedIn = false } = {}) => fetchImpl(origin + path, {
    redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: signedIn ? { Cookie: cookie } : {},
  });
  const json = async (path, options) => {
    const response = await get(path, options);
    expect(response.status === 200, `${path} answered ${response.status}`);
    return response.json();
  };

  await check("health", async () => {
    const body = await json("/health");
    expect(body.ok === true, "ok is not true");
    return `mode ${String(body.mode)}, execution ${String(body.executionMode)}`;
  });
  await check("public status", async () => {
    const body = await json("/api/status");
    expect(body.authorizationMode === "FIREBASE_SESSION", "authorizationMode is not FIREBASE_SESSION");
    const leaked = PUBLIC_STATUS_ONLY.filter((field) => field in body);
    expect(leaked.length === 0, `a caller without a session sees ${leaked.join(", ")}`);
    expect(body.modelAcceptance?.status === "accepted", "model acceptance is not accepted");
    return `model acceptance ${String(body.modelAcceptance.evaluationId)}`;
  });
  await check("sign-in configuration", async () => {
    const body = await json("/api/auth/config");
    expect(body.enabled === true && body.provider === "firebase-google", "Google sign-in is not enabled");
  });
  await check("sign-in page", async () => {
    const response = await get("/login");
    expect(response.status === 200, `/login answered ${response.status}`);
  });
  await check("signed-out refusals", async () => {
    const app = await get("/app/");
    expect(app.status === 302 && app.headers.get("location") === "/login", `/app/ answered ${app.status} and did not send the visitor to /login`);
    for (const path of ["/api/auth/me", "/insights/page", "/evidence/approved-photos", "/evidence/approved-photos/photo-01/image"]) {
      const { status } = await get(path);
      expect(status === 401, `${path} answered ${status}, expected 401`);
    }
  });

  let signedIn = false;
  // A target that fails a public check may not be the service, so it is not given the cookie.
  const publicFailed = results.some((result) => PUBLIC_CHECKS.includes(result.name) && result.status === "FAIL");
  const skipped = !cookieFile ? "no --cookie-file" : publicFailed ? "a public check failed" : undefined;
  if (skipped) {
    for (const name of SIGNED_IN_CHECKS) record("NOT RUN", name, skipped);
  } else {
    signedIn = await check("session", async () => {
      cookie = readSessionCookie(cookieFile);
      const body = await json("/api/auth/me", { signedIn: true });
      expect(body.ok === true, "the session was not accepted");
    });
    if (!signedIn) for (const name of SIGNED_IN_CHECKS.slice(1)) record("NOT RUN", name, "no accepted session");
  }

  if (signedIn) {
    let status;
    await check("status flags", async () => {
      status = await json("/api/status", { signedIn: true });
      const runtime = status.runtimeAvailability;
      expect(runtime, "/api/status returned the public view");
      const wrong = [];
      for (const flag of ["jobCreationAvailable", "jobSheetPersistenceAvailable", "durableIdempotencyConfigured", "liveModelCallsEnabled"]) {
        if (runtime[flag] !== true) wrong.push(`${flag} is off`);
      }
      if (runtime.dailyGeminiCallCap?.enforced !== true) wrong.push("Gemini cap is not enforced");
      if (runtime.dailyGeminiCallCap?.policy !== "budget-v2") wrong.push("budget policy is not budget-v2");
      if (status.syntheticOnlyModeEnabled !== true) wrong.push("synthetic-only mode is off");
      for (const name of REQUIRED_INTEGRATIONS) {
        const wanted = !expectOff.includes(name);
        if (status.integrations?.[name] !== wanted) wrong.push(`${name} is ${wanted ? "off" : "on, expected off"}`);
      }
      const uploadOpen = runtime.orderUploadOpen === true;
      if (uploadOpen !== (orderUpload === "on")) wrong.push(`order upload is ${uploadOpen ? "on" : "off"}, expected ${orderUpload}`);
      expect(wrong.length === 0, wrong.join("; "));
      return `order upload ${orderUpload}${expectOff.length ? `; expected off: ${expectOff.join(", ")}` : ""}`;
    });
    await check("model versions", async () => {
      expect(status?.modelVersions, "model versions are not reported");
      expect(status.modelVersions.state === "verified", `model versions are ${String(status.modelVersions.state)}`);
    });
    await check("Gemini calls left for this account", async () => {
      const budget = status?.runtimeAvailability?.geminiBudget;
      expect(budget?.available === true, "the budget could not be read");
      expect(budget.callsLeftToday > 0, `${String(budget.callsLeftToday)} calls left today`);
      return `${budget.callsLeftToday} calls`;
    });
    await check("insights page", async () => {
      const parsed = InsightsPageResponseSchema.safeParse(await json("/insights/page", { signedIn: true }));
      expect(parsed.success, "the response does not match this commit's Insights contract");
      const { sections } = parsed.data;
      const broken = Object.entries(sections)
        .filter(([, section]) => section.status === "unavailable" && section.reason !== "not_connected")
        .map(([name, section]) => `${name} ${section.reason}`);
      expect(broken.length === 0, `unavailable: ${broken.join(", ")}`);
      const needed = ["models", "history", ...(requireLot ? ["latestPlan", "jobCard"] : [])];
      const missing = needed.filter((name) => sections[name].status !== "ready");
      expect(missing.length === 0, `not ready: ${missing.join(", ")}`);
      return Object.entries(sections).map(([name, section]) => `${name}=${section.status === "ready" ? "ready" : section.reason}`).join(" ");
    });
    await check("approved photos", async () => {
      const body = await json("/evidence/approved-photos", { signedIn: true });
      expect(!/expectedLabel|photos\/photos/.test(JSON.stringify(body)), "the list shows an expected label or an object name");
      const listed = (body.photos ?? []).map((photo) => `${photo.id} ${photo.imageUrl}`);
      const wanted = PHOTO_IDS.map((id) => `${id} /evidence/approved-photos/${id}/image`);
      expect(JSON.stringify(listed) === JSON.stringify(wanted), "the list is not the ten approved photos");
      const digests = new Set();
      for (const id of PHOTO_IDS) {
        const response = await get(`/evidence/approved-photos/${id}/image`, { signedIn: true });
        expect(response.status === 200, `${id} answered ${response.status}`);
        expect(response.headers.get("content-type") === "image/jpeg" && response.headers.get("x-content-type-options") === "nosniff",
          `${id} has the wrong headers`);
        const bytes = new Uint8Array(await response.arrayBuffer());
        const clean = sanitizePhoto(bytes);
        expect(clean.ok && Buffer.from(clean.bytes).equals(Buffer.from(bytes)), `${id} is not a JPEG with metadata removed`);
        digests.add(createHash("sha256").update(bytes).digest("hex"));
      }
      expect(digests.size === PHOTO_IDS.length, `${digests.size} distinct images, expected ${PHOTO_IDS.length}`);
      return "ten distinct images";
    });
  }

  if (!budgetToken) {
    record("NOT RUN", "budget-v2 counters", "no --budget");
  } else {
    await check("budget-v2 counters", async () => {
      const token = await budgetToken();
      const { day } = istWindows(now());
      const read = async (scope) => {
        const id = budgetCounterId({ pool: "live", scope, subject: "all", window: day });
        const response = await fetchImpl(`${firestoreUrl}/budget_counters/${id}`, {
          redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${token}` },
        });
        // A counter is created by the first charge of the IST day.
        if (response.status === 404) return null;
        expect(response.status === 200, `reading the ${scope} counter answered ${response.status}`);
        const { fields } = await response.json();
        const units = Number(fields?.units?.integerValue);
        expect(fields?.policyVersion?.stringValue === "budget-v2" && Number.isSafeInteger(units), `the ${scope} counter is not a budget-v2 record`);
        return units;
      };
      const attempts = await read("day");
      const spent = await read("cost_day");
      const absent = attempts === null || spent === null ? " (a counter has no document: nothing charged to it this IST day)" : "";
      const spentInr = (spent ?? 0) / 1e6;
      const used = `IST day ${day}: ${attempts ?? 0} attempts, Rs ${spentInr.toFixed(2)}${absent}`;
      if (!limits) return `${used}; limits not given, remainder not checked`;
      const total = limits.dayLimit - (attempts ?? 0);
      const ordinary = total - (limits.reserve?.units ?? 0);
      const money = limits.dayCostCapInr - spentInr;
      const left = `${Math.max(0, ordinary)} ordinary and ${Math.max(0, total)} total attempts left, Rs ${Math.max(0, money).toFixed(2)} under the cap`;
      expect(total > 0 && money > 0, `${used}; ${left}`);
      return `${used}; ${left}`;
    });
  }

  return results;
}

export function exitCode(results, { requireAll = false } = {}) {
  if (results.some((result) => result.status === "FAIL")) return 1;
  return requireAll && results.some((result) => result.status === "NOT RUN") ? 2 : 0;
}

function readLimits(path) {
  const config = readGeminiBudgetConfig({
    USTAAD_GEMINI_BUDGET_POLICY: "budget-v2", GEMINI_BUDGET_LIMITS: readFileSync(path, "utf8"),
  });
  if (!config.configured) throw new TypeError("--limits-file is not a valid GEMINI_BUDGET_LIMITS value.");
  return config.limits;
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "cookie-file": { type: "string" }, budget: { type: "boolean" }, "limits-file": { type: "string" },
      "require-lot": { type: "boolean" }, "expect-off": { type: "string" }, "order-upload": { type: "string", default: "on" },
      "require-all": { type: "boolean" }, out: { type: "string" },
    },
  });
  if (!process.env.BASE) throw new TypeError("Set BASE to the URL of the revision.");
  if (!["on", "off"].includes(values["order-upload"])) throw new TypeError("--order-upload takes on or off.");
  const expectOff = values["expect-off"]?.split(",").filter(Boolean) ?? [];
  const unknown = expectOff.filter((name) => !REQUIRED_INTEGRATIONS.includes(name));
  if (unknown.length) throw new TypeError(`--expect-off names an unknown integration: ${unknown.join(", ")}`);
  const results = await runPreflight({
    base: process.env.BASE,
    cookieFile: values["cookie-file"],
    budgetToken: values.budget
      ? async () => execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
      : undefined,
    limits: values["limits-file"] ? readLimits(values["limits-file"]) : undefined,
    requireLot: values["require-lot"],
    expectOff,
    orderUpload: values["order-upload"],
  });
  for (const { status, name, detail } of results) console.log(`${status.padEnd(7)}  ${name}${detail ? `: ${detail}` : ""}`);
  const count = (status) => results.filter((result) => result.status === status).length;
  console.log(`${count("PASS")} passed, ${count("FAIL")} failed, ${count("NOT RUN")} not run`);
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, "preflight.json"),
      JSON.stringify({ base: process.env.BASE, checkedAt: new Date().toISOString(), results }, null, 2) + "\n", { mode: 0o600 });
  }
  process.exitCode = exitCode(results, { requireAll: values["require-all"] });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`release-preflight: ${error.message}`);
    process.exitCode = 1;
  });
}
