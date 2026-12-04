import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { RETIRED_WORDING } from "../src/product-wording.js";

// Founder decision, 2026-11-26 (CLAUDE.md section 4): Momentum is presented as a product, so no
// string a user can read names the hackathon or the competition. Identifiers such as the
// HACKATHON_DEMO mode, module paths and element IDs are code, not text, and are allowed.
const root = fileURLToPath(new URL("..", import.meta.url));
const SOURCES = ["index.mjs", "src", "web/src", "public/impact.html", "prompts"];
const LITERAL = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`|>[^<>{}\n]+</g;
const WORDING = /hackathon|builder cup|competition/i;
const CODE = /^["'`>]?(?:HACKATHON_DEMO(?::v\d+)?|[\w./-]*hackathon[\w./-]*)["'`<]?$/i;

function files(entry) {
  const full = path.join(root, entry);
  let stats;
  try { stats = statSync(full); } catch { return []; }
  if (stats.isFile()) return [entry];
  return readdirSync(full).flatMap((name) => files(path.join(entry, name)));
}

test("no user-facing string names the hackathon or the competition", () => {
  const found = [];
  for (const file of SOURCES.flatMap(files).filter((f) => /\.(?:m?js|tsx?|html|md|txt)$/.test(f))) {
    for (const literal of readFileSync(path.join(root, file), "utf8").match(LITERAL) ?? []) {
      if (WORDING.test(literal) && !CODE.test(literal.trim())) found.push(`${file}: ${literal.slice(0, 120)}`);
    }
  }
  assert.deepEqual(found, []);
});

// Founder decision, 2026-12-04 (ARC-FIN-UX-20): the app is a live product, so the server, the
// landing page and the job card use "predicted", "advised", "test lots" and "lot history" instead
// of these words. Identifiers, enum values, cookie names and paths are one token with no space,
// so a literal that is a single token is code. Comments are not shown to anyone.
const TICKET_WORDS = ["modeled", "modelled", "model estimate", "prototype", "simulated", "synthetic", "demo",
  "hackathon", "sample data", "illustrative"];
const SERVER_SOURCES = ["index.mjs", "src", "site/index.html", "site/login.html", "site/src"];
// Not on any route the product links to, each with the reason it is outside this check:
const OUTSIDE = new Set([
  // The previous interface at /classic, unlinked until ARC-M6-22 retires it; its text is checked
  // by browser tests of its own.
  "src/operator-ui.js", "src/supervisor-auth-client.js", "src/ui/workflow.js", "src/ui/api.js", "src/ui/components.js",
  "src/ui/welcome.js", "src/impact-ui.js",
  // The local backup, which index.mjs only starts off Cloud Run and labels as mock output on purpose.
  "src/mock-agents.js",
]);
// Stored Arc session records carry this identity label, so the schema must still accept it.
// No screen, answer or card shows it.
const STORED_VALUES = new Set(['src/state-schemas.js: "Demo session, simulated"']);
const COMMENT = /\/\*[\s\S]*?\*\/|(^|[^:"'`\\\w])\/\/.*$/gm;
const SINGLE_TOKEN = /^[^\s]*$/;

function retiredLiterals(file, source) {
  const found = [];
  for (const literal of source.replace(COMMENT, "$1").match(LITERAL) ?? []) {
    const text = literal.slice(1, -1).replace(/\$\{[^}]*\}/g, "");
    if (RETIRED_WORDING.test(text) && !SINGLE_TOKEN.test(text.trim())) found.push(`${file}: ${literal.slice(0, 120)}`);
  }
  return found;
}

test("the retired-wording pattern covers every word the founder decision lists", () => {
  for (const word of TICKET_WORDS) assert.match(`A ${word} figure.`, RETIRED_WORDING, word);
  for (const word of ["predicted", "advised", "test lots", "lot history", "reference lots", "low confidence"]) {
    assert.doesNotMatch(`A ${word} figure.`, RETIRED_WORDING, word);
  }
});

test("the check finds a retired word in a sentence and passes an identifier", () => {
  assert.deepEqual(retiredLiterals("x.js", `const a = "Model estimates require review."; const b = "mock-demo";`),
    ["x.js: \"Model estimates require review.\""]);
  assert.deepEqual(retiredLiterals("x.js", "const c = `${demoMode ? \"on\" : \"off\"} today`; // a demo note"), []);
  assert.deepEqual(retiredLiterals("x.html", "<p>Watch demo</p>"), ["x.html: >Watch demo<"]);
});

test("no server, landing or job-card string uses retired wording", () => {
  const found = [];
  for (const file of SERVER_SOURCES.flatMap(files).filter((f) => /\.(?:m?js|html)$/.test(f) && !OUTSIDE.has(f))) {
    found.push(...retiredLiterals(file, readFileSync(path.join(root, file), "utf8")));
  }
  assert.deepEqual(found.filter((entry) => !STORED_VALUES.has(entry)), []);
});

// Config text that Arc answers and /api/status show. Audit records of past owner decisions keep
// the words they were signed with and are not shown.
test("no config text that Arc or the status route shows uses retired wording", () => {
  const read = (name) => JSON.parse(readFileSync(path.join(root, "config", name), "utf8"));
  const scope = read("arc-scope.json");
  const acceptance = read("model-acceptance.json");
  const shown = [
    ...Object.values(scope.replies).flatMap((reply) => typeof reply === "string" ? [reply] : Object.values(reply)),
    ...Object.values(scope.suggestions),
    ...read("arc-metrics.json").metrics.flatMap((metric) =>
      [metric.label, metric.labelFallback, metric.basis, metric.description, metric.insufficient.missing].filter(Boolean)),
    ...acceptance.notes,
    ...Object.values(acceptance.targetUse).map(({ reason }) => reason),
  ];
  assert.ok(shown.length > 20);
  assert.deepEqual(shown.filter((text) => RETIRED_WORDING.test(text)), []);
});
