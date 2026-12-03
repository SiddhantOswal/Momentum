# Change: pitch-day Gemini limits, two warm instances, fewer public URLs

- Date: 2026-12-03
- Approved by: Om, in the session ("Yes, apply them"), after the product and engineering audit of 3 Dec.
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`.

## State before (read 3 Dec)
- Serving: `momentum-finals-prod1`, 100%. Image `prepagent@sha256:96070610…`, which is Cloud Build `44c53dc7` from commit `efb7e82` (tag `finals-f11dcc7194e2`). The service template is the same revision.
- `GEMINI_BUDGET_LIMITS`: the "until 3 December" set from `changes/2026-11-30-finals-gemini-limits.md` (day 1,500, cost cap ₹600, no reserve). `USTAAD_PITCH_RESERVE_ACCOUNTS` is already set.
- Minimum instances 0, maximum 10, concurrency 80.
- Extra public tags: `finals` (`momentum-finals-rc1`), `firebase-preview` (`momentum-v3-d67dc57-preview`), `prod-candidate` (`momentum-v3-d67dc57-prod`), `yellowrc` (`momentum-v3-yellow-rc`).

## Why
- The pitch is on 4 December. With a ₹600 cap and no reserve, other users could stop Gemini for the presenters.
- A cold instance on stage adds start-up time and the model-version check to the first request.
- The four tags serve older or preview code at public URLs.

## Commands
1. New revision with the 3 to 5 December limits and the presenter reserve from the 30 Nov record, same image, no traffic:
   `gcloud run services update momentum --project=prepagent-hack --region=asia-south1 --no-traffic --revision-suffix=finals-prod2 --min-instances=2 --update-env-vars=^##^GEMINI_BUDGET_LIMITS=<limits JSON>`
   Limits JSON: `{"pool":"live","dayLimit":1500,"sessionDayLimit":150,"ipDayLimit":1200,"minuteLimit":60,"sessionMinuteLimit":15,"dayCostCapInr":3500,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":40},"photoUploads":{"perSessionPerDay":20},"reserve":{"units":200,"windowStart":"2026-12-04T02:30:00+08:00","windowEnd":"2026-12-05T02:29:59+08:00","grant":"pitch_reserve","sessionDayLimit":250,"costShareInr":750}}`. Validated with `readGeminiBudgetConfig` (unchanged since `efb7e82`): configured.
2. Read back the new revision: image digest, limits, `USTAAD_PITCH_RESERVE_ACCOUNTS` present, minimum instances 2, Ready, no startup errors.
3. `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod2=100`, then `/health`, `/` and the public `/api/status` on `https://momentum-ai.cloud.run`.
4. `gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --remove-tags=finals,firebase-preview,prod-candidate,yellowrc`. The revisions stay.

## Cost
- Gemini: up to ₹3,500 a day on 3 to 5 December instead of ₹600 (the 30 Nov record puts the three-day ceiling at ₹10,500 plus calls in flight). Actual use so far: 18 calls, ₹20.23 on 1 Dec; none on 2 Dec.
- Two warm instances (1 CPU, 1 GiB) for about three days: a few US dollars at idle rates (estimate, UNVERIFIED).

## Rollback
`gcloud run services update-traffic momentum --project=prepagent-hack --region=asia-south1 --to-revisions=momentum-finals-prod1=100` (same image, previous limits, no warm instances). Removed tags can be re-added with `--update-tags=<tag>=<revision>`.

## Afterwards (separate change, by 6 Dec 02:30 SGT)
Apply the "after the finals" limits from the 30 Nov record and set minimum instances back to 0.

## Result
Run 3 Dec 2026.
- The live image was confirmed as Cloud Build `44c53dc7` from `efb7e82` (tag `finals-f11dcc7194e2`, same digest), which includes reserve cost-share support (`8c2ab57`).
- `momentum-finals-prod2` created, no traffic: same image, 48 settings as `finals-prod1`, the limits JSON above, `USTAAD_PITCH_RESERVE_ACCOUNTS` kept, origin `https://momentum-ai.cloud.run`, minimum 2 and maximum 10 instances, concurrency 80, Ready, no warnings in its logs.
- Traffic: `momentum-finals-prod2` 100%. Live: `/` 200, `/login` 200, `/app/` 302 to `/login`, `/health` 200, public `/api/status` with model acceptance `accepted` and no budget fields.
- Tags `finals`, `firebase-preview`, `prod-candidate`, `yellowrc` removed; each answers 404. Revisions kept.
- NOT RUN: a signed-in read of the remaining Gemini calls and a presenter-account check of the reserve (needs a presenter's Google sign-in in a browser); a PO1 run on this revision.
