# ADR-0019: Release evidence files

Status: Accepted in `finals-plan.md` (30 November 2026). Version check amended below.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0006, ADR-0016. Ticket INS-06.

## Context

- Insights shows no software-check count or photo score because no stored run exists (`web/src/pages/insights/Sections.tsx`, `EvidenceTiles`).
- `.dockerignore` excludes `config` except named files, and `tools/prepare-release-snapshot.py` ships a fixed `CONFIG_FILES` list and fails if a listed file is missing. `test/release-config-files.test.js` requires every config file named in `src/` to be in both.
- The service has no commit identifier: the snapshot excludes `.git` and no code reads a commit variable (search of `src`, `index.mjs`, `tools`, `ops`).
- `README.md:68` states 7 of 10 from an earlier evaluation.

## Decision

Two files, written only by tools from real runs, never by hand: `config/release-checks.json` and `config/photo-accuracy.json`. Both are added to `.dockerignore` and `CONFIG_FILES`. Both are always present; before a run each is exactly:

```json
{ "schemaVersion": 1, "status": "not_run" }
```

`config/release-checks.json` after a run (shape only; values are placeholders):

```ts
{
  schemaVersion: 1;
  status: "recorded";
  testedCommit: string;            // 40 hex
  testedAt: string;                // ISO instant
  tool: string;                    // repository path of the writer
  nodeVersion: string;
  suites: {                        // exactly one of each id
    id: "unit" | "evals_offline" | "browser" | "web_build";
    command: string;
    status: "passed" | "failed" | "not_run";
    total: number | null; passed: number | null; failed: number | null; skipped: number | null;
    durationMs: number | null;
  }[];
}
```

Counts are null for `web_build` and for `not_run`. Otherwise `total = passed + failed + skipped`, and `passed` status requires `failed = 0`. Commands are those in plan section 7.

`config/photo-accuracy.json` after a run:

```ts
{
  schemaVersion: 1;
  status: "recorded";
  testedCommit: string;
  ranAt: string;
  tool: string;
  productPath: "POST /evidence/classify-photo";
  registryVersion: string;         // version in config/approved-photos.json
  model: string; settingsVersion: string; promptVersion: string;
  total: 10; matched: number; mismatched: number; failed: number;   // sum is 10
  results: { photoId: string; photoSha256: string;
             outcome: "matched" | "mismatched" | "failed"; errorCode: string | null }[];  // 10 entries
}
```

No expected or returned label is written. Only the counts leave the server (ADR-0016). A refused or failed call counts as `failed`, and the run is not repeated to improve the score. If a run is repeated for another reason, record both.

Version check: the deployment sets `USTAAD_RELEASE_COMMIT`. A section is `ready` only when the file parses, `status` is `recorded` and `testedCommit` equals that value; `photoAccuracy` also requires `registryVersion`, `model`, `settingsVersion` and `promptVersion` to match the running configuration. Anything else is `unavailable` with `not_connected`.

Because the files cannot name the commit that contains them: test commit X, run the tools, build from a tree that differs from X only in these two files and `docs/`, and set `USTAAD_RELEASE_COMMIT=X`. The snapshot tool must enforce this: when either file is `recorded`, it fails if `git diff X` or untracked files touch any shipped path other than the two files.

## Plan points that do not fit the code

- "Naming the tested commit" cannot be checked by the running service today. The environment variable and the snapshot guard above are additions.
- A "missing" file would break the snapshot and the shipped-tree test, so absence is expressed by `not_run`.
- A live photo run needs a deployed product path. If it runs on preview, a second build carrying the file is needed; record both revisions. The plan puts INS-06 last, so this costs one extra build.

## Alternatives

- Read results from CI at run time: a new dependency and credentials, and CI does not run browser tests. Rejected.
- Store results in Firestore: separates evidence from the build it describes. Rejected.
- Text typed into the page: not traceable. Rejected.

## Consequences

- Failure modes: invalid or mismatched file shows "not connected"; the page and other sections are unaffected. The server must start with either file in any state.
- Retries: none at run time.
- Quotas and cost: no cost per page load. One photo run is ten Gemini calls against the day limit (more if capacity refusals are retried); rupee cost UNVERIFIED. Preview runs spend the production budget.
- The commit variable is asserted by the deployer; the snapshot guard and the change record are the control. It does not prove the image digest.
- Rollback: prior revisions carry their own files and variable.
