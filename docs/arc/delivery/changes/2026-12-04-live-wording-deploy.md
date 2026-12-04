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
Not run yet.
