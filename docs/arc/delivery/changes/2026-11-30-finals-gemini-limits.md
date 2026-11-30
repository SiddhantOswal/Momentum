# Cloud change: Gemini and database limits for the finals

- Date written: 30 November 2026; replaced on 1 December 2026 with the owner's new values and spend ceiling.
- Status: NOT APPLIED. The budget alert and the BigQuery quota have been applied; no limit setting of the service has.
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`.

## Owner decision, 1 December 2026

Credits of 25,000 INR cover the next 40 days. Spend may reach 20,000 INR at most; the other 5,000 INR is a buffer that is not to be used.

## Live values

Read from the serving revision `momentum-v3-d67dc57-prod` on 1 December 2026: day 300, session 40, address 120, minute 20, session minute 6, day cost cap 600 INR, lot plans 10 per session, no photo upload limit, reserve 80 attempts for 4 December SGT. At most 4 instances.

## Three settings of `GEMINI_BUDGET_LIMITS`

| Setting | Until 3 Dec 02:30 SGT | 3 to 5 December | From 6 Dec 02:30 SGT |
|---|---|---|---|
| Attempts a day | 1,500 | 1,500 | 300 |
| Per session a day / a minute | 150 / 15 | 150 / 15 | 40 / 6 |
| Per address a day | 1,200 | 1,200 | 120 |
| Per minute, all | 60 | 60 | 20 |
| Day cost cap, INR | 600 | 3,500 | 100 |
| Lot plans per session a day | 40 | 40 | 10 |
| Photo and order uploads per account a day | 20 | 20 | 5 |

Account database requests (`config/account-limits.json`, ships with the image): 300 an hour and 2,000 a day for each instance, from 60 and 500.

Until 3 December:

```json
{"pool":"live","dayLimit":1500,"sessionDayLimit":150,"ipDayLimit":1200,"minuteLimit":60,"sessionMinuteLimit":15,"dayCostCapInr":600,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":40},"photoUploads":{"perSessionPerDay":20}}
```

3 to 5 December:

```json
{"pool":"live","dayLimit":1500,"sessionDayLimit":150,"ipDayLimit":1200,"minuteLimit":60,"sessionMinuteLimit":15,"dayCostCapInr":3500,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":40},"photoUploads":{"perSessionPerDay":20}}
```

After the finals:

```json
{"pool":"live","dayLimit":300,"sessionDayLimit":40,"ipDayLimit":120,"minuteLimit":20,"sessionMinuteLimit":6,"dayCostCapInr":100,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":10},"photoUploads":{"perSessionPerDay":5}}
```

### Presenter reserve

Add this only when `USTAAD_PITCH_RESERVE_ACCOUNTS` is set in the same command, to the 3 to 5 December JSON. Without presenter accounts nobody can use the reserve, and it takes 200 attempts and 750 INR from everyone else on each day it is configured.

```json
"reserve":{"units":200,"windowStart":"2026-12-04T02:30:00+08:00","windowEnd":"2026-12-05T02:29:59+08:00","grant":"pitch_reserve","sessionDayLimit":250,"costShareInr":750}
```

Requests from one network address (`index.mjs`, ships with the image): 1,200 a minute on each instance, from 300, because a venue shares one address.

## Capacity not changed here

The release command sets `--concurrency=20 --max-instances=4`, so 80 requests at once. Each open dashboard holds one request for its live feed, so about 80 open tabs would leave no room. Recommendation to the release owner for 3 to 5 December: `--concurrency=80`, after a load check on preview. Effect on memory and cost: UNVERIFIED.

## Spend ceiling

Cost per attempt: 2.29 INR on average over 4 recorded attempts; a full-length explanation is 7.84 INR before input. Neither includes a page summary or a photo call. NOT MEASURED again.

| Part | Calculation | INR |
|---|---|---|
| 1 and 2 December | 2 x 600 | 1,200 |
| 3 to 5 December | 3 x 3,500 | 10,500 |
| 35 days after, to about 9 January | 35 x 100 | 3,500 |
| All day caps | | 15,200 |
| Calls in flight when a cap is reached, 3 to 5 December | 3 days x 120 calls x 7.84 | 2,822 |
| Gemini, caps plus that overrun | | 18,022 |
| Left under 20,000 for every other service | | 1,978 |

- This is not a billing stop. A timed-out call adds nothing to the rupee counter, and Cloud Run, BigQuery, storage and builds are outside it. Spend must be read in the billing console each morning from 3 to 5 December and weekly after.
- Money already spent from the credits before 1 December is UNVERIFIED: it was not readable from here. If more than about 1,900 INR beyond the above has gone, the day caps must come down.
- If the 3 to 5 December values stay after 6 December 02:30 SGT, 35 days could cost far more than the ceiling. The third change is required.

## What the limits do not control

- Vertex AI capacity: HTTP 429 `RESOURCE_EXHAUSTED` was seen on the router role on 30 November. Raising these limits does not raise Google's quota. No quota request has been made.
- BigQuery: a project daily query quota is set, below.

## Commands (NOT RUN)

The image must contain the current finals code: older code rejects `photoUploads` and `costShareInr` and then permits no Gemini call.

```
gcloud run services update momentum --region=asia-south1 --project=prepagent-hack \
  --image=<release image digest> --no-traffic \
  --update-env-vars="^##^GEMINI_BUDGET_LIMITS=$(cat <limits file>)##USTAAD_PITCH_RESERVE_ACCOUNTS=<accounts>"
gcloud run services update-traffic momentum --region=asia-south1 --project=prepagent-hack --to-revisions=<new revision>=100
```

Check first that the service template matches the serving revision. After each update, read back the environment and `/api/status` before moving traffic. The second and third changes keep the same image.

Day counters run on the IST day, which starts at 02:30 Singapore time, and are shared by preview and production.

## Rollback

Move traffic to the prior revision: `gcloud run services update-traffic momentum --region=asia-south1 --project=prepagent-hack --to-revisions=<prior revision>=100`. A revision keeps its own environment.

## Budget alert

- Reason: warn before the ceiling. An alert does not stop spending.
- Cost: none. Rollback: `gcloud billing budgets delete <name> --billing-account=<account>`.
- Command:

```
gcloud billing budgets create --billing-account=<account> --display-name="Momentum ceiling 20000 INR" \
  --budget-amount=20000INR --start-date=2026-12-01 --end-date=2027-01-09 --credit-types-treatment=exclude-all-credits \
  --threshold-rule=percent=0.25 --threshold-rule=percent=0.50 --threshold-rule=percent=0.75 --threshold-rule=percent=0.90
```

## BigQuery daily query quota

Owner decision, 1 December 2026: cap the project at 1 TiB of query data a day, from the default of 200 TiB.

- Reason: a ceiling on database spend that normal use does not reach. The highest day from 24 to 30 November was 4.15 GiB.
- Effect when reached: every BigQuery query in the project is refused until the quota day ends (midnight US Pacific time).
- Cost: none to set. At the cap, about 550 INR a day by an estimate from list price that was not checked against the invoice. Held at the cap on many days it would pass the spend ceiling, so it is lowered after the finals to 50 GiB a day.
- Command:

```
curl -X POST -H "Authorization: Bearer $(gcloud auth print-access-token)" -H "Content-Type: application/json" \
  "https://serviceusage.googleapis.com/v1beta1/projects/prepagent-hack/services/bigquery.googleapis.com/consumerQuotaMetrics/bigquery.googleapis.com%2Fquota%2Fquery%2Fusage/limits/%2Fd%2Fproject/consumerOverrides?force=true" \
  -d '{"overrideValue":"1048576"}'
```

The value is in MiB. After the finals the same call with `51200`.

- Rollback: delete the override (`DELETE` on the name the command returns, with `force=true`).
- Result: applied 1 December 2026; read back as 1,048,576 MiB (operation `quf.p33-514663464609-5a077102-d6c7-41e8-89b9-e8bf5bb5706c`). The 50 GiB step after the finals is NOT RUN.

