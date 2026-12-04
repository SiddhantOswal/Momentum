# Change: deploy ARC-FIN-UX-21 (cleaner order card)

- Date: 2026-12-04. Approved by: Om ("deploy it once merged", standing for today's UI fixes).
- Service: Cloud Run `momentum`, `asia-south1`. Before: `momentum-finals-prod4` at 100%.
- What changes: only the image. The order card drops the "Approved samples" label (the select keeps the accessible name "Purchase order"), the "Gemini reads the file once…" hint and the upload retention note; the Arc order step drops "Approved samples only." The dropdown prompt reads "Choose a purchase order".
- Checks: `tsc` and build pass; `npm test` 1732 of 1736 (2 known laptop failures); browser 357 of 358 (the `/classic` welcome-screen focus test, known flaky, untouched); the new order-card checks fail with the old card.
- Commands: snapshot, one Cloud Build, deploy `momentum-finals-prod5` with no traffic, settings diff against `finals-prod4`, move traffic, live checks.
- Rollback: `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod4=100`.

## Result
Not run yet.
