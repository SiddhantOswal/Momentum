# Change: deploy the planned-lots card (ARC-FIN-INS-12)

- Date: 2026-12-04
- Approved by: Om, in the session ("Yes, deploy").
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`.
- Before: `momentum-finals-prod2` serves 100% and is the service template (pitch-day limits, presenter reserve, minimum 2, maximum 10 instances, concurrency 80).

## What changes
Only the image: `main` at `9991971` (the card from `3bceb5d`, plus the `websocket-driver` 0.8.3 update) (adds `GET /insights/run-dates` and the "Planned lots by run date" Insights card; QA MERGE, security GO). Settings, secrets, limits and scaling are inherited unchanged from the template.

## Commands
1. `npm --prefix web run build`; `tools/prepare-release-snapshot.py`; one `gcloud builds submit` with `cloudbuild.yaml` (smoke test, audit).
2. `gcloud run deploy momentum --project=prepagent-hack --region=asia-south1 --image=<image@digest> --no-traffic --revision-suffix=finals-prod3`; read back image, settings count, limits, origin and scaling against `finals-prod2`.
3. `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod3=100`; check `/`, `/health`, public `/api/status`; signed-in check of the card.

## Cost
One Cloud Build (a few rupees). The card's query reads at most 50 MiB per call under the per-account request limit.

## Rollback
`gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod2=100`.

## Result
Run 4 Dec 2026.
- First build from `35f555d` (Cloud Build `e183acd8`) failed its dependency audit: new critical advisories for `websocket-driver` 0.7.5. Updated to 0.8.3 without force (lockfile only), tests and evals re-run, merged as `1c53c00`.
- Build from `9991971` (Cloud Build `e82bd1ac`, manifest `86e3dfca…`) passed the smoke test and audit; image `prepagent@sha256:44f587b9…`.
- `momentum-finals-prod3` created with no traffic: 48 of 48 settings identical to `finals-prod2`, minimum 2 and maximum 10 instances, concurrency 80, Ready.
- Traffic: `momentum-finals-prod3` 100%. `/` 200, `/app/` 302 to `/login`, `/health` 200, `/insights/run-dates` without sign-in 401.
- Signed in as Om: `/insights/run-dates` returned 20 Nov 11 lots 67.6 vs 64.7 kg INR 160, and 12 Nov 18 lots 90.5 vs 89.1 kg INR 61; the Insights card shows both dates and "November 2026: 29 lots, 30,974 boxes. Predicted scrap 158.1 kg with the entered setup and 153.8 kg with Momentum's. Predicted saving 4.3 kg, ₹221."
- `momentum-finals-prod2` kept for rollback.
