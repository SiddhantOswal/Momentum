# Test baseline before the finals work

Run on 30 November 2026 (IST) on this laptop, Node 26.13.1, branch `arc/ARC-FIN-integration` at `058e08d` (code identical to `5eb3de6`; the later commit changes records only). Product records were being edited in the same worktree during the run.

| Command | Result |
|---|---|
| `npm test` | 1393 tests, 1391 pass, 0 fail, 0 cancelled, 2 skipped |
| `npm run eval:offline` | Exit 0. Suites reported NOT BUILT stay NOT BUILT, including tool-registry and privacy-logging |
| `npm --prefix web run build` | Exit 0, with a chunk size warning |
| `PLAYWRIGHT_PORT=4391 PLAYWRIGHT_CHANNEL=chrome npm run test:ui` | Exit 0, 238 passed |

These are offline software tests. No live Gemini, BigQuery or Firestore call was made. Node 26 differs from the Node 22 used in CI and the container.
