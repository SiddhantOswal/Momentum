# Change: deploy ARC-FIN-UX-20 (product wording, filled panels, no mic)

- Date: 2026-12-04
- Approved by: Om, in the session ("deploy it once merged").
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`. Before: `momentum-finals-prod3` at 100% and the service template.

## What changes
Only the image: `main` with ARC-FIN-UX-20A and 20B merged. Settings, secrets, limits and scaling are inherited unchanged.

## Checks before the build
`tsc` and web build pass; `npm test` 1736, 1732 pass, 2 known laptop failures (python3); `eval:offline` 245 of 245; browser 357 of 358 (the failing "leaving and returning while a plan runs" also fails on `main`); built `public/app` and `public/site` contain none of the retired words.

## Commands
Snapshot, one Cloud Build, `gcloud run deploy momentum --image=<digest> --no-traffic --revision-suffix=finals-prod4`, settings diff against `finals-prod3`, `update-traffic --to-revisions=momentum-finals-prod4=100`, live checks.

## Rollback
`gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod3=100`.

## Result
Run 4 Dec 2026.
- Build from `c31f1f2` (Cloud Build `66d2c5a5`, manifest `169d1483…`) passed the smoke test and audit; image `prepagent@sha256:35faf851…`.
- `momentum-finals-prod4`: 48 of 48 settings identical to `finals-prod3`, minimum 2, maximum 10, concurrency 80, Ready. Traffic `momentum-finals-prod4` 100%.
- Live: `/` 200, `/health` 200; public `/api/status` and the landing page carry none of the retired words (the landing script keeps an internal variable name). Signed in, after a reload to the new bundle `index-DXgYEE1-.js`: all eleven `/app` routes scanned clean; Home reads "Start with a purchase order."; the catalog card shows its pre-read prompt; the Arc composer has a send button and no mic.
- A tab opened before the switch kept the old bundle until reloaded.
- `momentum-finals-prod3` kept for rollback.
