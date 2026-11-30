# Cloud change: Gemini limits for 3 to 5 December

- Date written: 30 November 2026. Ticket: ARC-FIN-GEM-01 (spec F7.1, F7.2).
- Status: NOT RUN. No cloud command has been run. The values marked "proposal" need the owner.
- Service: Cloud Run `momentum`, `asia-south1`, project `prepagent-hack`.

## Live values

From `data/finals-cloud-inventory.md` (read 30 November): day 300, session 40, address 120, minute 20, session minute 6, day cost cap 600 INR, lot plans 10 per session, reserve 80 attempts from 4 December 00:00 to 5 December 00:00 (+08:00) with a session limit of 120. `USTAAD_PITCH_RESERVE_ACCOUNTS` is not set. `demoSessionMint` and `pitchClaim` below come from `2026-11-26-v3-production-deploy.md`; the inventory does not list them. Read the live JSON back before running.

## Proposed GEMINI_BUDGET_LIMITS, 3 to 5 December

```json
{"pool":"live","dayLimit":300,"sessionDayLimit":40,"ipDayLimit":120,"minuteLimit":20,"sessionMinuteLimit":6,"dayCostCapInr":800,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":10},"photoUploads":{"perSessionPerDay":5},"reserve":{"units":80,"windowStart":"2026-12-04T02:30:00+08:00","windowEnd":"2026-12-05T02:29:59+08:00","grant":"pitch_reserve","sessionDayLimit":120,"costShareInr":280}}
```

| Change | Value | Basis |
|---|---|---|
| `dayCostCapInr` | 600 to 800 | Owner decision, 30 November |
| `reserve.costShareInr` | 280 | Proposal for the owner; arithmetic below |
| `reserve` window | 4 December 02:30 to 5 December 02:29:59 SGT | Proposal; see "Day reset" |
| `photoUploads.perSessionPerDay` | 5 | Proposal (F-Q4). Unset, upload stays off |

## Arithmetic

Recorded cost: 4 attempts, 9.14 INR, 2.29 INR an attempt (two PO1 runs, `2026-11-26-v3-production-deploy.md`). It is a small sample and includes no page summary or photo call. F7.1 requires cost per call to be measured again, with both, before this change is applied: NOT RUN.

Calls in flight when a cap is reached. Spend is recorded after each response, and every role times out within 40 seconds (`config/arc-models.json`), so unrecorded calls come from at most two minute windows: `minuteLimit` admitted at the end of one and `minuteLimit` at the start of the next, 2 x 20 = 40 public calls (`test/gemini-cost-cap-overshoot.test.js`).

The share must cover that public overrun and the 80 reserved attempts: (40 + 80) x 2.29 = 274.80 INR. `costShareInr` must be at least 274.80. Proposed for the owner: 280.

| Item | Calculation | INR |
|---|---|---|
| Public attempts | (300 - 80) x 2.29 | 503.80 |
| Reserved attempts | 80 x 2.29 | 183.20 |
| All 300 attempts | 300 x 2.29 | 687.00 |
| Public part of the cap | 800 - 280 | 520.00 |
| Public calls in flight when it is reached | 40 x 2.29 | 91.60 |
| Share left after that overrun | 280 - 91.60 | 188.40 |

- At 2.29 INR, 520 INR pays for 227 public attempts, above the 220 the attempt limit allows.
- The share covers the 80 reserved attempts after a full public overrun with 5.20 INR to spare. Above 2.33 INR an attempt it no longer does (280 / 120). Recompute the share from the new measurement.
- Explanation at its maximum output costs more than the average used here: 8,192 output tokens x 9.90 USD per million (`config/gemini-prices.json`) at 0.01034 USD per INR (`src/fx-fallback.json`, 9 October) is 7.84 INR before input tokens. At that cost 40 calls in flight are 313.74 INR, 80 reserved attempts 627.47 INR and both 941.21 INR, above the whole 800 INR cap. No share below the cap covers that case; 280 rests on the 2.29 INR average.
- Presenter sessions in the window can pass the 800 INR cap by up to 2 x 6 = 12 calls each.
- The cost counter is one total. Presenter spend before the public part is used up also reduces what the public has left.
- Like the 80 attempts, the share is held on every IST day while `reserve` is configured. On 3 and 5 December the public part is 520 INR, 80 below today's cap, and nobody can spend the share.
- Spend ceiling over the three days: 3 x 800 = 2,400 INR, against 1,800 INR at 600, before the overrun above and the unrecorded calls below. Both are caps, not forecasts.

## Spend the rupee counter does not see

A call that times out reports no usage, so it adds nothing to the rupee counter, whatever Vertex bills for it. The attempt still counts against the attempt limits. A response whose cost cannot be written is only logged (`gemini_budget_cost_unrecorded`). The rupee cap is therefore not a spend ceiling: a billing budget alert on project `prepagent-hack` is required before this change is applied. Amount and recipients: owner decision. Alert: NOT CONFIGURED by this record; whether one exists is UNVERIFIED.

## Presenter behaviour

Inside the window a presenter is not charged to or checked against the shared minute limit, and is bound by `sessionMinuteLimit` (6) and the reserve session limit (120). One Arc turn can use up to 3 attempts, so confirm in rehearsal that 6 a minute is enough. Outside the window, including a rehearsal on 3 December, presenters have the ordinary limits and no rupee share.

## Day reset

Counters run on the IST day, which resets at 02:30 Singapore time. The live window (4 December 00:00 to 5 December 00:00 SGT) starts 2.5 hours before a reset, so presenter calls between 00:00 and 02:30 draw on the 3 December counters, and calls after 02:30 start again on the 4 December counters. The proposed window is exactly the IST day of 4 December. The pitch time is not recorded here.

## Commands (NOT RUN)

The image must contain this ticket's code (see "Rollback"). Presenter accounts are supplied at deployment and never committed.

```
gcloud run services update momentum --region=asia-south1 --project=prepagent-hack \
  --image=<release image digest> --no-traffic \
  --update-env-vars="^##^GEMINI_BUDGET_LIMITS=$(cat <limits file>)##USTAAD_PITCH_RESERVE_ACCOUNTS=<accounts>"
gcloud run services update-traffic momentum --region=asia-south1 --project=prepagent-hack --to-revisions=<new revision>=100
```

When: before 3 December 02:30 SGT. Applied earlier, 800 INR also covers the days before. Check first that the service template matches the serving revision, because `services update` starts from the latest template. After the update, read back the environment and `/api/status` before moving traffic.

## Second change: restore 600 INR (NOT RUN)

After the IST day of 5 December ends, that is on or after 6 December 02:30 SGT, deploy a limits-only revision with the same commands and this JSON. It also removes `reserve`, because a configured reserve keeps holding attempts from the public after its window; keeping it is the owner's choice.

```json
{"pool":"live","dayLimit":300,"sessionDayLimit":40,"ipDayLimit":120,"minuteLimit":20,"sessionMinuteLimit":6,"dayCostCapInr":600,"demoSessionMint":{"perIpPerHour":30},"pitchClaim":{"attemptsPerIpPerHour":5},"lotPlans":{"perSessionPerDay":10},"photoUploads":{"perSessionPerDay":5}}
```

## Rollback

- Move traffic to the prior revision: `gcloud run services update-traffic momentum --region=asia-south1 --project=prepagent-hack --to-revisions=<prior revision>=100`. A Cloud Run revision keeps its own environment, so the prior revision reads its old JSON and never sees the new one. Day counters are shared and carry over.
- Do not pair the new JSON with older code. The limit schema is strict: code before this ticket rejects `costShareInr` (and `d67dc57` also rejects `photoUploads`), reports the limits invalid and permits no Gemini call. This includes deploying an older image on top of the current service template. In that case set the old JSON in the same command.
- This ticket's code accepts the old JSON unchanged. With no `costShareInr` no rupees are held; the presenter exemption from the shared minute limit still applies inside the window.

## Cost

Gemini spend up to the caps above. Limits-only revisions add no build.
