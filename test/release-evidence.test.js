// The release evidence files of ADR-0019 (spec F3.13, F3.14): the tool that records the
// test run, the guard on the release snapshot and what the page may show.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { InsightsPageResponseSchema, ReleaseChecksFileSchema } from "../src/insights/contracts.js";
import { readReleaseEvidence } from "../src/insights/release-evidence.js";
import { buildInsightsSnapshot } from "../src/insights/snapshot.js";
import { summaryFacts } from "../src/insights/summary-facts.js";
import { nodeTestCounts, playwrightCounts, recordReleaseChecks } from "../tools/record-release-checks.mjs";
import { fixture } from "./fixtures/arc-turn-runner.js";
import { summaryDeps } from "./fixtures/page-summary.js";
import { checksFile, evidenceDeps, photoFile, TESTED_COMMIT } from "./fixtures/release-evidence.js";

const principal = fixture().principal;
const snapshot = (deps) => buildInsightsSnapshot({ principal }, { ...summaryDeps([]), ...deps });
const NOT_CONNECTED = { status: "unavailable", reason: "not_connected" };

test("a recorded run for the deployed commit is served without the fields the page does not need", async () => {
  const result = InsightsPageResponseSchema.parse(await snapshot(evidenceDeps()));
  const { softwareChecks, photoAccuracy } = result.sections;
  assert.equal(softwareChecks.status, "ready");
  assert.deepEqual(softwareChecks.data.suites[1],
    { id: "evals_offline", status: "failed", total: 57, passed: 54, failed: 3, skipped: 0 });
  assert.deepEqual(photoAccuracy, { status: "ready", data: {
    testedCommit: TESTED_COMMIT, ranAt: "2026-11-30T20:00:00.000Z", model: photoFile().model,
    total: 10, matched: 6, mismatched: 3, failed: 1,
  } });
  assert.doesNotMatch(JSON.stringify([softwareChecks, photoAccuracy]), /command|photoId|Sha256|durationMs/);
});

const unit = (change) => checksFile({ suites: checksFile().suites.map((suite) =>
  (suite.id === "unit" ? { ...suite, ...change } : suite)) });
const placeholder = { schemaVersion: 1, status: "not_run" };

for (const [name, change] of [
  ["the files are missing", { softwareChecks: null, photoAccuracy: null }],
  ["the files are placeholders", { softwareChecks: placeholder, photoAccuracy: placeholder }],
  ["the deployment names another commit", { commit: "b2".repeat(20) }],
  ["the deployment names no commit", { commit: undefined }],
  ["the figures do not add up", { softwareChecks: unit({ passed: 1203 }), photoAccuracy: photoFile({ matched: 7, mismatched: 2 }) }],
]) {
  test(`both sections are not connected when ${name}`, async () => {
    const deps = evidenceDeps(change);
    if ("commit" in change && change.commit === undefined) delete deps.env.USTAAD_RELEASE_COMMIT;
    const { sections } = await snapshot(deps);
    assert.deepEqual([sections.softwareChecks, sections.photoAccuracy], [NOT_CONNECTED, NOT_CONNECTED]);
  });
}

test("a passed suite with a failure, a counted build and a repeated suite are refused", () => {
  const suites = checksFile().suites;
  for (const file of [
    unit({ failed: 1, passed: 1200 }),
    checksFile({ suites: suites.map((suite) => (suite.id === "web_build" ? { ...suite, total: 0, passed: 0, failed: 0, skipped: 0 } : suite)) }),
    checksFile({ suites: [suites[0], suites[0], suites[2], suites[3]] }),
  ]) assert.equal(ReleaseChecksFileSchema.safeParse(file).success, false);
  assert.equal(ReleaseChecksFileSchema.safeParse(checksFile()).success, true);
});

for (const [name, change] of [
  ["another photo registry", { photoAccuracy: photoFile({ registryVersion: "other" }) }],
  ["another settings version", { photoAccuracy: photoFile({ settingsVersion: "arc-models-v999" }) }],
  ["another prompt", { photoAccuracy: photoFile({ promptVersion: "photo/v999" }) }],
  ["a deployment serving another model", { env: { GEMINI_MODEL: "gemini-other" } }],
]) {
  test(`a photo score recorded with ${name} is not shown`, async () => {
    const { sections } = await snapshot(evidenceDeps(change));
    assert.deepEqual(sections.photoAccuracy, NOT_CONNECTED);
    assert.equal(sections.softwareChecks.status, "ready");
  });
}

test("the committed checks file is the not-run placeholder or a complete record", async () => {
  const file = await readReleaseEvidence("softwareChecks");
  if (file.status === "not_run") assert.deepEqual(file, placeholder);
  else ReleaseChecksFileSchema.parse(file);
});

test("Arc says the recorded results are on the page and quotes no figure from them", async () => {
  const facts = summaryFacts(await snapshot(evidenceDeps()));
  assert.deepEqual(facts.filter(({ group }) => group === "checks").map(({ phrase }) => phrase),
    ["software checks (shown on the page)", "photo score (shown on the page)"]);
});

const summaryLines = (mark, counts) => ["tests", "suites", "pass", "fail", "cancelled", "skipped", "todo"]
  .map((name) => `${mark} ${name} ${counts[name] ?? 0}`).join("\n");

test("counts are read from what node:test really prints, in both forms", () => {
  const directory = mkdtempSync(join(tmpdir(), "momentum-counts-"));
  try {
    const file = join(directory, "sample.test.mjs");
    writeFileSync(file, `import test from "node:test";
test("a", () => {}); test("b", () => {}); test("c", () => { throw new Error("# pass 99"); });
test("d", { skip: true }, () => {}); test("e", { todo: true }, () => {});`);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    for (const reporter of ["spec", "tap"]) {
      const { stdout } = spawnSync(process.execPath, ["--test", `--test-reporter=${reporter}`, file], { encoding: "utf8", env });
      assert.deepEqual(nodeTestCounts(stdout), { total: 5, passed: 2, failed: 1, skipped: 2 }, reporter);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  assert.throws(() => nodeTestCounts("all good"), /no "tests" count/);
  assert.throws(() => nodeTestCounts(summaryLines("#", { tests: 4, pass: 3 })), /do not add up/);
});

test("a flaky or unexpected browser result is not counted as passed", () => {
  const report = JSON.stringify({ stats: { expected: 7, unexpected: 2, flaky: 1, skipped: 3 } });
  assert.deepEqual(playwrightCounts(report), { total: 13, passed: 7, failed: 3, skipped: 3 });
});

function repository(files) {
  const root = mkdtempSync(join(tmpdir(), "momentum-release-"));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
  const write = (name, text) => {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  };
  git("init", "--quiet");
  for (const [name, text] of Object.entries(files)) write(name, text);
  const commit = () => {
    git("add", "--all");
    git("-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", "commit", "--quiet", "--no-verify", "-m", "state");
    return git("rev-parse", "HEAD").trim();
  };
  return { root, write, commit, head: commit(), remove: () => rmSync(root, { recursive: true, force: true }) };
}

const passing = async (id) => ({
  exitCode: 0, durationMs: 5, stdout: summaryLines("ℹ", { tests: 3, pass: 3 }),
  report: id === "browser" ? JSON.stringify({ stats: { expected: 4, unexpected: 0, flaky: 0, skipped: 0 } }) : undefined,
});
const record = (repo, options = {}) => recordReleaseChecks({ root: repo.root, run: passing, nodeVersion: "v22.0.0", ...options });
const outcomes = ({ suites }) => Object.fromEntries(suites.map(({ id, status, total }) => [id, [status, total]]));

test("the tool records what each suite reported against the checked-out commit", async () => {
  const repo = repository({ "src/a.js": "a\n" });
  try {
    repo.write("docs/note.md", "allowed\n");
    const result = await record(repo, { now: () => new Date("2026-12-02T03:04:05.000Z") });
    assert.deepEqual([result.testedCommit, result.testedAt, result.nodeVersion],
      [repo.head, "2026-12-02T03:04:05.000Z", "v22.0.0"]);
    assert.deepEqual(outcomes(result), {
      unit: ["passed", 3], evals_offline: ["passed", 3], browser: ["passed", 4], web_build: ["passed", null],
    });
  } finally {
    repo.remove();
  }
});

test("a skipped suite is not run, and a failed build leaves the browser tests not run", async () => {
  const repo = repository({ "src/a.js": "a\n" });
  try {
    const ran = [];
    const result = await record(repo, {
      skip: ["evals_offline"],
      run: async (id) => {
        ran.push(id);
        return { ...await passing(id), exitCode: id === "web_build" ? 1 : id === "unit" ? 7 : 0 };
      },
    });
    assert.deepEqual(ran, ["unit", "web_build"]);
    assert.deepEqual(outcomes(result), {
      unit: ["failed", 3], evals_offline: ["not_run", null], browser: ["not_run", null], web_build: ["failed", null],
    });
    await assert.rejects(record(repo, { skip: ["lint"] }), /Unknown suite/);
  } finally {
    repo.remove();
  }
});

test("nothing is recorded from a changed tree, a moved HEAD or a suite without tests", async () => {
  const repo = repository({ "src/a.js": "a\n" });
  try {
    await assert.rejects(record(repo, { run: async () => ({
      exitCode: 0, durationMs: 1, stdout: summaryLines("#", {}),
    }) }), /reported no tests/);
    await assert.rejects(record(repo, { skip: ["browser"], run: async (id) => {
      if (id === "unit") {
        repo.write("src/b.js", "b\n");
        repo.commit();
      }
      return passing(id);
    } }), /HEAD moved/);
    repo.write("src/a.js", "changed\n");
    await assert.rejects(record(repo), /Commit or remove these before recording: src\/a\.js/);
  } finally {
    repo.remove();
  }
});

const SNAPSHOT_TOOL = fileURLToPath(new URL("../tools/prepare-release-snapshot.py", import.meta.url));
const SNAPSHOT = `
import importlib.util, pathlib, sys
spec = importlib.util.spec_from_file_location('release_snapshot', sys.argv[1])
module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
try:
    module.prepare_snapshot(sys.argv[2], sys.argv[3], 'HEAD')
except ValueError as error:
    print(error)
else:
    print('built')
`;

test("the release snapshot ships recorded evidence only with the tested code", () => {
  const lists = readFileSync(SNAPSHOT_TOOL, "utf8");
  const names = (list) => [...new RegExp(`^${list} = \\[([^\\]]*)\\]`, "m").exec(lists)[1].matchAll(/'([^']+)'/g)].map(([, name]) => name);
  const repo = repository({
    ...Object.fromEntries(names("ROOT_FILES").map((name) => [name, "x\n"])),
    ...Object.fromEntries(names("CONFIG_FILES").map((name) => [`config/${name}`, "{}\n"])),
    ".gitignore": "*.log\npublic/app/\n",
    "ops/cloudbuild-private.yaml": "x\n", "src/a.js": "a\n", "web/src/page.ts": "p\n",
  });
  const output = mkdtempSync(join(tmpdir(), "momentum-snapshot-"));
  let attempt = 0;
  const build = () => execFileSync("python3", ["-c", SNAPSHOT, SNAPSHOT_TOOL, repo.root, join(output, `${attempt += 1}`)],
    { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }).trim();
  try {
    repo.write("config/release-checks.json", JSON.stringify(checksFile({ testedCommit: repo.head })));
    repo.write("docs/record.md", "allowed\n");
    repo.write("public/app/index.html", "built\n");
    repo.commit();
    assert.equal(build(), "built");
    for (const [path, text, original] of [
      ["src/a.js", "changed\n", "a\n"], ["web/src/page.ts", "changed\n", "p\n"],
      ["src/new.js", "untracked\n"], ["src/ignored.log", "ignored\n"],
    ]) {
      repo.write(path, text);
      assert.match(build(), new RegExp(`differ from it: ${path.replaceAll(".", "\\.")}$`), path);
      if (original) repo.write(path, original);
      else rmSync(join(repo.root, path));
    }
    repo.write("config/release-checks.json", JSON.stringify(checksFile()));
    assert.match(build(), /could not be compared/);
    repo.write("config/release-checks.json", JSON.stringify(placeholder));
    repo.write("src/a.js", "changed\n");
    assert.equal(build(), "built");
  } finally {
    repo.remove();
    rmSync(output, { recursive: true, force: true });
  }
});
