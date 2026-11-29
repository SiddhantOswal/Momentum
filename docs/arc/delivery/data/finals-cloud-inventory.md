# Cloud inventory before the finals work

Read on 30 November 2026 (IST) with read-only `gcloud` commands in project `prepagent-hack`. Nothing was changed. Secret values were not read.

## Cloud Run `momentum`, `asia-south1`

- Serving: `momentum-v3-d67dc57-prod`, 100% (tag `prod-candidate`). Other tags at 0%: `firebase-preview` (`momentum-v3-d67dc57-preview`), `yellowrc` (`momentum-v3-yellow-rc`).
- Runtime account: `prepagent-run@prepagent-hack.iam.gserviceaccount.com`.
- Minimum instances: not set on the serving revision.
- `USTAAD_AUTH_MODE=FIREBASE_SESSION`, `USTAAD_PUBLIC_ORIGIN=https://momentum-ai.cloud.run`, `BUCKET=prepagent-hack-data`, `USTAAD_PLANT_ID=PLANT-01`, `USTAAD_SYNTHETIC_ONLY=true`.
- Off: `USTAAD_ENABLE_HISTORICAL_EVIDENCE`, `USTAAD_ENABLE_IMPACT_SUMMARY`, `USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION`, `USTAAD_ENABLE_DEFECT_DIAGNOSIS`, `USTAAD_ENABLE_ARC_METRICS`.
- Not set: `USTAAD_PITCH_RESERVE_ACCOUNTS`.
- `GEMINI_BUDGET_LIMITS`: day 300, session 40, address 120, minute 20, session minute 6, day cost cap ₹600, lot plans 10 per session, reserve 80 from 4 December 00:00 to 5 December 00:00 (+08:00) with a session limit of 120.

## Storage `gs://prepagent-hack-data`

- Region `asia-south1`, uniform bucket-level access, soft delete 7 days.
- No lifecycle rule.
- Bucket bindings are the legacy project owner, editor and viewer roles. The runtime account reaches objects through a project-level role.

## Runtime account roles (project level)

`momentumFirebaseSessionCreator`, `ustaadSupervisorTokenVerifier` (custom), `aiplatform.user`, `bigquery.dataEditor`, `bigquery.jobUser`, `cloudtranslate.user`, `datastore.user`, `pubsub.publisher`, `storage.objectAdmin`.

No new role is needed for photo serving or upload. `storage.objectAdmin` is wider than needed; narrowing it is not part of this release.

## Firestore TTL

Active on `arc_sessions`, `arc_task_runs`, `budget_counters`, `budget_reservations`, `idempotency`, `lot_heads`, `lot_revisions`, `po_reviews`, `trace_events`, `traces`, `turns`, `weather_cache`, `weather_observations`. None on `account_live/*/lots`.

## Secrets (names only)

`arc-pitch-reserve-code`, `momentum-weather-api-key`, `ustaad-hackathon-session-signing`.

## Not checked

Firebase authorized domains, BigQuery quotas, billing budgets, Vertex AI quota.
