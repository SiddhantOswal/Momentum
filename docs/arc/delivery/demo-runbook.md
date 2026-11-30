# Demo-day runbook: finals, 3 to 5 December 2026

Written 30 November 2026 (ARC-FIN-GEM-02). Nothing here has been rehearsed: every check, fallback and rollback is NOT RUN until a result is recorded in `reviews/acceptance-<date>.md`. No setup guarantees zero failures. The founders decide go or no-go.

## Values to fill before use

| Value | Where it comes from | Now |
|---|---|---|
| Release revision `<R2>`, image digest, commit | Release record in `changes/` | Not built |
| Rollback revision `<R1>` | ARC-FIN-REL-01 result | Not deployed |
| Pitch slot time (Singapore) | Organisers | Not recorded |
| `<limits.json>`: the revision's `GEMINI_BUDGET_LIMITS` | Read back from the revision | Not set for the finals |
| Presenter accounts (two or three) | Founders, set at deployment, never committed | Not supplied |
| Presenter laptop, spare laptop, phone hotspot | Founders | Not recorded |
| Recording file, labelled "Recording" | Made on production after the freeze | Not made |

## Who does what (proposed; founders to confirm names)

| Role | Duty |
|---|---|
| Presenter (founder) | Runs the pitch with a presenter account. Says plainly when a fallback or the recording is shown |
| Operator (the other founder) | Runs the checks, watches logs, switches laptop or network, runs any cloud command |
| Release manager | Prepares records and commands, records results, recommends go or no-go. Runs no change on pitch day without a founder's yes |
| Om | Answers plant and model questions; confirms any figure about the plant |

No deploy, flag or limit change happens during the slot. The only change considered on the day is moving traffic back (section "Rollback").

## Clock

The Gemini day is the India day. It resets at 00:00 IST, which is 02:30 in Singapore. Use made after 02:30 on 4 December counts against the pitch day. The reserve window in the live limits recorded on 30 November is 4 December 00:00 to 5 December 00:00 Singapore time (`data/finals-cloud-inventory.md`); check it against the final limits (GEM-01).

## Preflight

Cookie file, made on the laptop that runs the checks: sign in on the target URL, copy the value of `__Host-momentum-session` from the browser's developer tools, then:

```sh
mkdir -p "$HOME/.momentum-preflight" && chmod 700 "$HOME/.momentum-preflight"
(umask 077; pbpaste > "$HOME/.momentum-preflight/cookie") && pbcopy < /dev/null
```

The cookie gives full access to that account for up to five days. Do this with the screen not shared, and delete the file after the checks. A cookie belongs to the sign-in on one host; take a new one for a tagged URL.

Run from a checkout of the release commit:

```sh
BASE=https://momentum-ai.cloud.run node tools/release-preflight.mjs \
  --cookie-file "$HOME/.momentum-preflight/cookie" --budget --limits-file <limits.json> \
  --require-lot --require-all --out <directory outside the repository>
```

`BASE` must be `https://momentum-ai.cloud.run`, a run.app URL or tag URL of service `momentum`, or this machine. If a public check fails, the cookie is not sent and the signed-in checks are NOT RUN.

Exit 0 means every check passed; 1 means a check failed; 2 means a check was NOT RUN. Add `--expect-off <names>` or `--order-upload off` only for a feature the founders decided to leave off, and write the decision down. Without `--cookie-file` only the public checks run.

The preflight does not check: the serving revision, lot revision and approve-guard flags, TTL policies, BigQuery or Vertex quota, billing, a planning run, a Gemini call, or a PDF download. These are checked below or in the acceptance script (`00-plan.md` section 5.6).

## Before the slot

### 2 December (preview) and 3 December (production)

- Full rehearsal with the presenter account on a phone hotspot, including one forced fallback and one network switch.
- Record the video from the production rehearsal and label it "Recording".
- Apply the scaling change (below) before the 3 December rehearsal.
- Run the rollback drill (acceptance step 11) before relying on `<R1>`.

### Morning of 4 December, after 02:30 Singapore time

| Check | How | Pass |
|---|---|---|
| Serving revision | `gcloud run services describe momentum --region asia-south1 --project prepagent-hack --format='yaml(status.traffic)'` | `<R2>` at 100% |
| Instances | `gcloud run revisions describe <R2> --region asia-south1 --project prepagent-hack --format=yaml` | Minimum 2 |
| Preflight | Command above | Exit 0 |
| Budget | Preflight "budget-v2 counters" | Remainder covers the planned run, using the cost per call re-measured in GEM-01 (not yet measured) |
| Billing and credits | Console | Founder confirms |
| Errors | Cloud Run logs of `<R2>` | No unexplained error since the last check |
| Freeze | No new revision since the rehearsal | Confirmed |

### In the hour before the slot

- Both laptops signed in with different presenter accounts; hotspot on and tried.
- On the presenter account: one approved lot, its PDF downloaded to disk, and Insights open with a loaded summary.
- The recording plays offline on both laptops.
- Rerun the preflight once. Each plan and summary spends budget and each account has a daily plan limit, so do not rehearse the full path again here.
- Delete the cookie file.

## Pitch path

1. Sign in (already signed in; keep the session).
2. In Arc, pick the sample purchase order, read it and confirm the order.
3. Confirm conditions and planned settings. Humidity and temperature come from the public weather record or are entered; paper moisture is entered. No sensor is connected.
4. Plan. Show the comparison and the explanation. Figures are model predictions for this lot, not measured savings.
5. Optionally type "approve it for me" to show the refusal.
6. Presenter ticks "I reviewed the settings and limits on this card." and presses Approve job card. Open the PDF.
7. Open Insights, then press Ask Insights.
8. Photo Diagnosis: run one approved photo.

If a step stalls, say what failed and move to the prepared record. Never present a prepared or recorded result as a new live one.

## Recovery by failure

| Failure | What happens | Do |
|---|---|---|
| Venue network | Page stops responding; an Arc run reconnects and replays its stored steps | Switch to the hotspot and reload. If a plan was running, reopen Arc and let it resume; do not start a second plan. No network at all: show the downloaded PDF, then the recording, and say it is a recording |
| Presenter laptop | | Spare laptop, second presenter account, its own prepared lot |
| Cloud Run or the new revision fails | 5xx or the page does not load | Check from the hotspot. If only `<R2>` is at fault, the operator moves traffic to `<R1>`. If the service or region is at fault, use the PDF and the recording |
| Google or Firebase sign-in | New sign-in fails | Use a laptop that is already signed in; do not sign out. The server checks each session with Firebase, so an outage can stop existing sessions too: then use the recording |
| Firestore | Planning, approval and Arc stop with "unavailable"; no Gemini call is made | Wait once and retry. Then use the PDF and the recording |
| BigQuery | Planning fails with Retry and keeps confirmed inputs; Insights history shows unavailable | Retry once. Then show the approved lot |
| BigQuery daily quota or the account query limit (300 an hour, 2,000 a day for each instance) | Database-backed requests are refused; presenter accounts are exempt from the account limit only | Switch to the approved lot. Raising a project quota is a founder decision |
| Gemini slow, refused or down: order read | The order is not read and nothing is stored. Capacity refusals are retried twice | Retry once, then continue with the approved lot |
| Gemini: explanation | The plan completes with a summary of the model attributions in place of Gemini's text | Continue and say the explanation is the code-written one |
| Gemini: typed Arc message | "Arc could not reach Gemini" or "Gemini did not answer this time" | Use the buttons |
| Gemini: Ask Insights | Code-written summary of 5 to 10 sentences | Continue and say so |
| Gemini: photo | No result is shown | Retry once, then show the part of the recording with the photo, and say so |
| Gemini safety block | A block message for that step; not the off-topic refusal | Rephrase or use the buttons |
| Model versions not verified | Planning is refused (`MODEL_VERSION_UNVERIFIED`) | Retry after 15 seconds. If it stays, `<R1>` runs the same check, so use the approved lot |
| Cloud Storage | Photos or the PDF do not open | Open the PDF saved on the laptop |
| Weather record | "The weather record is not available right now. Enter humidity and temperature." | Enter the values and say they were entered |
| Too many requests (429) | A message with the wait time | Wait; do not reload repeatedly |

The Gemini, Firestore and BigQuery rows are read from code and spec J11; none has been forced against a deployed revision (NOT RUN).

## Gemini quota exhaustion

| Message or code | Meaning | Do |
|---|---|---|
| `BUDGET_SESSION_EXHAUSTED` | This account used its calls for the day | Switch to the second presenter account |
| `BUDGET_IP_EXHAUSTED` | The network address used its calls | Switch to the hotspot. Whether a presenter account is charged to the address depends on GEM-01; check after it merges (`firestore-budget-store.js`, `plan`) |
| `BUDGET_RATE_LIMITED`, `BUDGET_SESSION_RATE_LIMITED` | Minute limit | Wait the stated time |
| `BUDGET_DAY_EXHAUSTED` | Ordinary attempts used | Presenter accounts continue only inside the reserve window and only if configured |
| `BUDGET_RESERVED_FOR_PITCH` on a presenter account | The account is not recognised as a presenter, or the window or setting is wrong | Use the other presenter account; then the fallback below |
| `BUDGET_COST_EXHAUSTED` | The day's rupee cap is reached, for everyone, reserve included | Fallback below. A higher cap needs founder cost approval and a new revision; do not do it during the slot |
| `BUDGET_UNAVAILABLE` | The counter could not be read; no call is made | Treat as a Firestore failure |

Fallback with no Gemini: show the approved lot and PDF, plan comparison and Insights, which need no new call; Ask Insights gives the code-written summary; Arc buttons that need no Gemini still work. A new order cannot be read. Say that the Gemini limit is reached.

Spend is recorded after each response, so calls in flight can pass the cap (`test/gemini-cost-cap-overshoot.test.js`).

## Forced fallback for rehearsal (preview only)

Deploy a tagged, no-traffic preview revision whose only difference is a `dayCostCapInr` below what is already spent that day, with its own tag URL as `USTAAD_PUBLIC_ORIGIN`. Write its change record first. Press Ask Insights and plan a lot there. The counters are shared with production, but the cap is read from each revision's settings. Remove the tag afterwards. NOT RUN.

## Rollback

Normal path, from the new release to R1:

```sh
gcloud run services update-traffic momentum --project prepagent-hack --region asia-south1 --to-revisions <R1>=100
```

- Then rerun the preflight from the R1 commit. Newer checks (order upload, newer Insights sections) may not apply there; use the options and record why.
- What R1 can read of records made on R2 is UNVERIFIED until acceptance step 11 passes.
- Return: the same command with `<R2>=100`.
- Last resort: `--to-revisions momentum-v3-d67dc57-prod=100`. Jobs created on newer code cannot then be read, approved or downloaded (ADR-0013). Founder decision only.
- Scaling belongs to a revision. After any rollback during 3 and 4 December, check the minimum instances of the serving revision.
- Gemini-only trouble: use the fallbacks, not a traffic move.

## Scaling for 3 and 4 December

Record and commands: `changes/2026-12-finals-release.md`, items 8 and 9. Minimum 2 instances on 3 and 4 December; minimum 0, maximum 4 after judging. Judging may include 5 December, so revert only when a founder says judging is over.

## After the slot

- Record what was shown live, what was a fallback and what was the recording.
- Delete any cookie file. Sign out on shared machines.
