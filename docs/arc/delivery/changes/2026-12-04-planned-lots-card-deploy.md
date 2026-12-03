# Change: deploy the planned-lots card (ARC-FIN-INS-12)

- Date: 2026-12-04
- Approved by: Om, in the session ("Yes, deploy").
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`.
- Before: `momentum-finals-prod2` serves 100% and is the service template (pitch-day limits, presenter reserve, minimum 2, maximum 10 instances, concurrency 80).

## What changes
Only the image: `main` at `3bceb5d` (adds `GET /insights/run-dates` and the "Planned lots by run date" Insights card; QA MERGE, security GO). Settings, secrets, limits and scaling are inherited unchanged from the template.

## Commands
1. `npm --prefix web run build`; `tools/prepare-release-snapshot.py`; one `gcloud builds submit` with `cloudbuild.yaml` (smoke test, audit).
2. `gcloud run deploy momentum --project=prepagent-hack --region=asia-south1 --image=<image@digest> --no-traffic --revision-suffix=finals-prod3`; read back image, settings count, limits, origin and scaling against `finals-prod2`.
3. `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod3=100`; check `/`, `/health`, public `/api/status`; signed-in check of the card.

## Cost
One Cloud Build (a few rupees). The card's query reads at most 50 MiB per call under the per-account request limit.

## Rollback
`gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod2=100`.

## Result
Not run yet.
