# Change: finals release (R2) and demo-day settings

- Written: 30 November 2026 (ARC-FIN-GEM-02).
- Status: NOT RUN, every item. Nothing was read from or changed in the cloud while writing this.
- Approval: the owner authorized preview and production deploys from this laptop on 30 November (`STATUS.md` decision log). Items marked "founder" also need a yes at the time.
- Project `prepagent-hack`, service `momentum`, region `asia-south1`.
- Costs: none checked. Read the current price pages before each item and write the figure here.
- "Before" values below are from `data/finals-cloud-inventory.md` (read 30 November) and must be read again before running.

R1 (ARC-FIN-REL-01) has its own record and must exist before item 7. `<…>` values are filled at run time. The `gcloud` syntax in this record has not been run for these items.

## 0. Capture the state (read-only)

```sh
gcloud run services describe momentum --project prepagent-hack --region asia-south1 --format=export > <outside-repo>/momentum-before.yaml
gcloud storage buckets describe gs://prepagent-hack-data --format=json > <outside-repo>/bucket-before.json
gcloud firestore fields ttls list --project prepagent-hack --database='(default)'
```

- Reason: rollback values and the base for the environment file. Cost: to be checked. Rollback: none needed. Result: NOT RUN.

## 1. Build the image

```sh
npm --prefix web run build
npm run build:site
python3 tools/prepare-release-snapshot.py --output-dir <outside-repo>/snap-r2 --evidence <outside-repo>/snap-r2.json
# from the snapshot directory
gcloud builds submit . --project=prepagent-hack --config=cloudbuild.yaml --substitutions=_HEAD=<commit>,_SOURCE_SHA=<manifest sha>,_IMAGE=asia-south1-docker.pkg.dev/prepagent-hack/prepagent/prepagent:finals-<manifest sha 12>
```

- Reason: one image for preview and production, traceable to a commit. Confirm that the snapshot holds the built site and app before submitting.
- Cost: one Cloud Build and stored image: to be checked. Rollback: none; an unused image serves nothing. Result: NOT RUN.

## 2. Lifecycle and TTL (before any new revision takes requests)

| Item | Command | State |
|---|---|---|
| TTL on `account_plans` | `gcloud firestore fields ttls update expiresAt --collection-group=account_plans --enable-ttl --database='(default)' --project prepagent-hack --async` | NOT RUN (`2026-11-30-account-plans-ttl.md`) |
| `uploads/` deleted after 30 days | Applied 30 November (`2026-11-30-upload-retention.md`). Read back only: `gcloud storage buckets describe gs://prepagent-hack-data --format=json` | Applied; read-back before release NOT RUN. Deletion of an aged object not observed |
| `account_capacity` | No change recorded: the capacity writer is not built on this commit. Recheck when INS-09 merges | Open |

- Reason: stated retention. Cost: TTL deletes are billed as deletes: to be checked.
- Rollback: `... --collection-group=account_plans --disable-ttl ...`; removed documents are not restored. Result: NOT RUN.

## 3. IAM

No change planned: the inventory found no new role needed. If a permission error appears on preview, write a record for the single missing binding before adding it. Rollback: remove that binding.

## 4. Settings for the new revision

Write a complete environment file outside the repository from item 0, edit it, and pass the whole file. Do not rely on the service template, which holds the last deployed revision's settings. Presenter emails go only into this file.

| Setting | Before (30 November) | New | Reason | Cost to check |
|---|---|---|---|---|
| `USTAAD_ENABLE_HISTORICAL_EVIDENCE` | Off | `true` | Defect history and similar lots for every account | BigQuery queries per plan |
| `USTAAD_ENABLE_IMPACT_SUMMARY` | Off | `true` | Impact route | BigQuery |
| `USTAAD_ENABLE_INSIGHTS_HISTORY` | Not recorded | `true` | Monthly modeled history on Insights (INS-05) | BigQuery |
| `USTAAD_ENABLE_ARC_METRICS` | Off | `true` | Arc data answers | BigQuery |
| `USTAAD_ENABLE_APPROVED_PHOTO_CLASSIFICATION` | Off | `true` (needs `USTAAD_SYNTHETIC_ONLY=true`) | Ten photos shown and classified | Storage reads, Gemini |
| `USTAAD_ENABLE_DEFECT_DIAGNOSIS` | Off | `true`, founder: only if the upload gate passes (F6.8) | Photo upload | Storage, Gemini |
| `USTAAD_ENABLE_ORDER_UPLOAD` | Not recorded | `true` (owner instruction of 1 December, relayed by the QA-hardening session). Needs `USTAAD_AUTH_MODE=FIREBASE_SESSION`, durable PO reviews, `USTAAD_SYNTHETIC_ONLY=true`, budget-v2 with `photoUploads`. Security findings S1 and S5 repaired in `f083b4e`; deployed checks NOT RUN | Owner decision on PDF uploads (ADR-0020) | Storage, Gemini |
| `GEMINI_BUDGET_LIMITS` | Day 300, session 40, address 120, minute 20, session minute 6, cap Rs 600, plans 10, reserve 80 on 4 December (+08:00), reserve session 120 | The "Until 3 December" JSON of `2026-11-30-finals-gemini-limits.md`; then its 3 to 5 December JSON before 3 December 02:30 SGT, with the reserve only if presenter accounts are set. Spend ceiling 20,000 INR | Owner decision of 1 December | Gemini spend up to the day cap each IST day |
| `USTAAD_PITCH_RESERVE_ACCOUNTS` | Not set | Presenter emails (founder supplies) | Reserve for the pitch | None of its own |
| `USTAAD_RELEASE_COMMIT` | Not recorded | The tested commit (ADR-0019), after the evidence files are recorded on it | Release evidence on Insights | None |
| `USTAAD_PUBLIC_ORIGIN` | `https://momentum-ai.cloud.run` | Tag URL on preview, production URL on production | Sessions are bound to it | None |

All other settings stay as captured, including `USTAAD_AUTH_MODE=FIREBASE_SESSION`, the lot revision, approve guard, durable review, idempotency, trace, model version, job storage, BigQuery write, approval audit and budget-v2 settings, the optimizer settings and the secret references. Compare names before and after.

The cap holds one value with no date range, so raising it for 3 to 5 December and lowering it after are separate changes.

## 5. Preview revision

```sh
gcloud run deploy momentum --project=prepagent-hack --region=asia-south1 --image=<image@digest> --no-traffic --tag=finals --revision-suffix=finals-rc1 --concurrency=80 --max-instances=10 --session-affinity --env-vars-file=<outside-repo>/preview.env.yaml --set-secrets=<names as captured in item 0>
```

- Reason: acceptance on the real configuration with no user traffic. It writes to production stores.
- Cost: Cloud Run while used, Gemini from the shared day budget, BigQuery: to be checked.
- Rollback: `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --remove-tags=finals`. Result: NOT RUN.

## 6. Firebase authorized domain for the preview

Console, Authentication, Settings, Authorized domains: add the tag host. List the domains before and after (not checked on 30 November).

- Reason: Google sign-in on the tag URL. Cost: to be checked. Rollback: remove the domain. Result: NOT RUN.

## 7. Production revision and traffic

Deploy as item 5 (concurrency 80, maximum 10) with `--revision-suffix=finals-prod1`, no tag and the production environment file; read the settings back; then, after the gate verdict and a founder yes:

```sh
gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod1=100
```

- Reason: release. Cost: Cloud Run requests: to be checked.
- Rollback: `... --to-revisions=<R1>=100`. Last resort `momentum-v3-d67dc57-prod=100`, which loses access to newer jobs (ADR-0013). Keep both revisions. Result: NOT RUN.
- Verify: `tools/release-preflight.mjs` (`../demo-runbook.md`).

## 8. BigQuery daily query quota (founder)

First read observed use:

```sh
bq query --project_id=prepagent-hack --use_legacy_sql=false 'SELECT DATE(creation_time) AS day, SUM(total_bytes_billed) AS bytes, COUNT(*) AS jobs FROM `region-asia-south1`.INFORMATION_SCHEMA.JOBS_BY_PROJECT WHERE creation_time > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 14 DAY) AND job_type = "QUERY" GROUP BY day ORDER BY day'
```

Then set "Query usage per day" for the BigQuery API to the agreed value in Console, IAM and Admin, Quotas (command-line form not verified). Record the previous value.

- Reason: per-query byte caps and per-account limits do not bound a day's total (ADR-0014).
- Value: none yet; sized from the query above with the founders. A value set too low stops planning for everyone.
- Cost: the quota itself and the read query: to be checked. Rollback: restore the previous value or remove the override. Result: NOT RUN.

## 9. Minimum 2 instances for 3 to 5 December

Preferred: include `--min-instances=2` in the item 7 deploy made on 3 December, or deploy the same image and environment files again:

```sh
gcloud run deploy momentum --project=prepagent-hack --region=asia-south1 --image=<same image@digest> --no-traffic --revision-suffix=finals-warm --concurrency=80 --min-instances=2 --max-instances=10 --session-affinity --env-vars-file=<outside-repo>/prod.env.yaml --set-secrets=<as item 7>
gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-warm=100
```

- Reason: no cold start on stage (ADR-0006).
- Decided 1 December (Siddhant): concurrency 80, minimum 2 and maximum 10 for 3 to 5 December, then 0 and 4. Replaces the figures in ADR-0006. Not load tested.
- In-process limits are counted on each instance, so ten instances allow up to ten times the per-account query limit.
- Cost: two idle instances for the period: to be checked.
- Rollback: traffic to `momentum-finals-prod1`. Result: NOT RUN.

## 10. After judging

Deploy the same image with `--concurrency=80 --min-instances=0 --max-instances=4` and the "After the finals" JSON of `2026-11-30-finals-gemini-limits.md` (day cap 100 INR), no traffic, read back, then move traffic. This step is required to stay under the spend ceiling.

- Reason: end idle cost and the temporary cap. Cost: to be checked. Rollback: traffic to the prior revision. Result: NOT RUN.

## 11. Remove old preview tags

```sh
gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --remove-tags=firebase-preview,yellowrc,finals
```

Read the tag list first. `prod-candidate` is on the `d67dc57` revision; keep the revision.

- Reason: tagged revisions are public and spend under their own settings. Cost: none expected: to be checked.
- Rollback: `--update-tags=<tag>=<revision>`. Result: NOT RUN.
