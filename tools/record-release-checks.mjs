// Runs the release test suites on the checked-out commit and writes config/release-checks.json
// from what they report (ADR-0019).
// Usage: node tools/record-release-checks.mjs [--skip <suite id>]... [--replace]
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs, stripVTControlCharacters } from "node:util";
import { RELEASE_SUITE_IDS, ReleaseChecksFileSchema } from "../src/insights/contracts.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUTPUT = "config/release-checks.json";
const TOOL = "tools/record-release-checks.mjs";
// These may differ from the tested commit: neither changes what the suites run.
const MAY_DIFFER = [OUTPUT, "config/photo-accuracy.json"];

export const SUITES = Object.freeze({
  unit: { command: "npm test", argv: ["test"] },
  evals_offline: { command: "npm run eval:offline", argv: ["run", "eval:offline"] },
  web_build: { command: "cd web && npm run build", argv: ["run", "build"], directory: "web" },
  browser: { command: "npm run test:ui", argv: ["run", "test:ui"] },
});
// The browser tests load the built web app, so the build runs first.
const RUN_ORDER = ["unit", "evals_offline", "web_build", "browser"];

/** The counts from the summary node:test prints last, in its spec or TAP form. */
export function nodeTestCounts(output) {
  const text = stripVTControlCharacters(output);
  const read = (name) => {
    const found = [...text.matchAll(new RegExp(`^(?:ℹ|#) ${name} (\\d+)\\r?$`, "gm"))].at(-1);
    if (!found) throw new Error(`The test output has no "${name}" count.`);
    return Number(found[1]);
  };
  const [total, passed, failed, cancelled, skipped, todo] =
    ["tests", "pass", "fail", "cancelled", "skipped", "todo"].map(read);
  if (total !== passed + failed + cancelled + skipped + todo) throw new Error("The test counts do not add up.");
  return { total, passed, failed: failed + cancelled, skipped: skipped + todo };
}

/** The counts from Playwright's JSON report. */
export function playwrightCounts(report) {
  const { expected, unexpected, flaky, skipped } = JSON.parse(report).stats;
  // A test that needed a retry did not pass cleanly.
  const failed = unexpected + flaky;
  return { total: expected + failed + skipped, passed: expected, failed, skipped };
}

function suiteCounts(id, { stdout, report }) {
  const counts = id === "browser" ? playwrightCounts(report) : nodeTestCounts(stdout);
  if (!(counts.total > 0)) throw new Error(`${id} reported no tests.`);
  return counts;
}

function runSuite(id, { root }) {
  const { argv, directory = "." } = SUITES[id];
  const scratch = mkdtempSync(join(tmpdir(), "momentum-checks-"));
  const reportFile = join(scratch, "report.json");
  const env = { ...process.env, FORCE_COLOR: "0" };
  // Set inside a node:test run; a nested runner would then report to its parent.
  delete env.NODE_TEST_CONTEXT;
  const extra = id === "browser" ? ["--", "--reporter=list,json"] : [];
  if (id === "browser") env.PLAYWRIGHT_JSON_OUTPUT_NAME = reportFile;
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn("npm", [...argv, ...extra], { cwd: join(root, directory), env, stdio: ["ignore", "pipe", "inherit"] });
    let stdout = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    child.on("error", reject);
    child.on("close", (exitCode) => {
      let report;
      try {
        report = readFileSync(reportFile, "utf8");
      } catch (error) {
        if (error.code !== "ENOENT") return reject(error);
      } finally {
        rmSync(scratch, { recursive: true, force: true });
      }
      resolve({ exitCode, stdout, report, durationMs: Date.now() - started });
    });
  });
}

const git = (root, ...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });

/** The commit under test. Refuses a tree whose results could not be attributed to it. */
function testedHead(root) {
  const changed = git(root, "status", "--porcelain", "-z", "--no-renames", "--untracked-files=all")
    .split("\0").filter(Boolean).map((entry) => entry.slice(3))
    .filter((path) => !MAY_DIFFER.includes(path) && !path.startsWith("docs/"));
  if (changed.length > 0) throw new Error(`Commit or remove these before recording: ${changed.join(", ")}`);
  return git(root, "rev-parse", "HEAD").trim();
}

export async function recordReleaseChecks({
  root = ROOT, skip = [], run = runSuite, now = () => new Date(),
  nodeVersion = execFileSync("node", ["--version"], { encoding: "utf8" }).trim(),
} = {}) {
  const unknown = skip.filter((id) => !RELEASE_SUITE_IDS.includes(id));
  if (unknown.length > 0) throw new TypeError(`Unknown suite: ${unknown.join(", ")}. Use ${RELEASE_SUITE_IDS.join(", ")}.`);
  const testedCommit = testedHead(root);
  const results = new Map();
  for (const id of RUN_ORDER) {
    // Without a passing build the browser tests would exercise an older one.
    const stale = id === "browser" && results.get("web_build").status !== "passed";
    const suite = { id, command: SUITES[id].command, status: "not_run", total: null, passed: null, failed: null, skipped: null, durationMs: null };
    if (!skip.includes(id) && !stale) {
      const outcome = await run(id, { root });
      Object.assign(suite, id === "web_build" ? {} : suiteCounts(id, outcome), { durationMs: outcome.durationMs });
      suite.status = outcome.exitCode === 0 && !suite.failed ? "passed" : "failed";
    }
    results.set(id, suite);
  }
  if (testedHead(root) !== testedCommit) throw new Error("HEAD moved while the suites ran. Nothing was written.");
  return ReleaseChecksFileSchema.parse({
    schemaVersion: 1, status: "recorded", testedCommit, testedAt: now().toISOString(), tool: TOOL, nodeVersion,
    suites: RELEASE_SUITE_IDS.map((id) => results.get(id)),
  });
}

async function main(argv) {
  const { values } = parseArgs({
    args: argv, options: { skip: { type: "string", multiple: true }, replace: { type: "boolean" } },
  });
  const output = join(ROOT, OUTPUT);
  if (JSON.parse(readFileSync(output, "utf8")).status === "recorded" && !values.replace) {
    throw new Error("A run is already recorded. Keep a copy with the release record, then pass --replace.");
  }
  const record = await recordReleaseChecks({ skip: values.skip });
  writeFileSync(output, `${JSON.stringify(record, null, 2)}\n`);
  for (const { id, status, passed, total } of record.suites) {
    console.log(`${id}: ${status}${total === null ? "" : `, ${passed} of ${total} passed`}`);
  }
  if (record.suites.some(({ status }) => status !== "passed")) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`record-release-checks: ${error.message}`);
    process.exitCode = 1;
  });
}
