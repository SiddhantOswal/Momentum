# Preview deployment handover

For the session that deploys the preview. Written 1 December 2026.

## What to deploy

Branch `arc/ARC-FIN-integration` on `origin`, at its head. Do not deploy from the main checkout at `~/Developer/Momentum`, which is on an old branch with uncommitted files. Production traffic does not move: the preview is a tagged revision with no traffic.

Read first: `CLAUDE.md`, `WORKING-PROTOCOL.md`, `changes/2026-12-finals-release.md` (steps 0 to 6), `changes/2026-11-30-finals-gemini-limits.md`, `demo-runbook.md`.

## Steps

Follow items 0 to 6 of the release record in order and write each result into it.

- Limits: the "Until 3 December" JSON. Do not add the reserve or the 3 to 5 December cap to the preview.
- Presenter accounts: the line `USTAAD_PITCH_RESERVE_ACCOUNTS=...` is in `~/Developer/momentum-private/presenter-accounts.env` on the founder's laptop. Add it to the environment file kept outside the repository. Never commit or print the addresses.
- `USTAAD_ENABLE_ORDER_UPLOAD=true` on the preview. It also needs `USTAAD_AUTH_MODE=FIREBASE_SESSION`, `USTAAD_ENABLE_DURABLE_PO_REVIEWS=true`, `USTAAD_SYNTHETIC_ONLY=true` and `photoUploads` in the limits. Check on the preview: a PDF and a JPEG order are read, a repeat adds no object, and the stored JPEG carries no location data.
- `USTAAD_ENABLE_DEFECT_DIAGNOSIS` (photo upload): the release record requires the upload gate (F6.8), which has not run live. Ask the founder before setting it.
- Apply the `account_plans` TTL before the revision takes requests.
- Add the tag host to Firebase authorized domains, and set `USTAAD_PUBLIC_ORIGIN` to the tag URL.

## After the preview

1. `tools/release-preflight.mjs`, signed out and signed in (cookie file outside the repository, mode 600).
2. Acceptance script, `00-plan.md` section 5.6. Record PASS, FAIL or NOT RUN.
3. Live checks that have never run: Gemini calls on every path, the five sample orders with history evidence on, Ask Insights, the ten photos, cost per call, rollback.
4. Evidence run on the deployed commit: `tools/record-release-checks.mjs` and `tools/record-photo-accuracy.mjs`, then set `USTAAD_RELEASE_COMMIT` on the next revision.

## Not done on this code

- Capacity card (ARC-FIN-INS-09) and result reuse (ARC-FIN-GEM-04) are not built.
- Ask Insights shows no message when its session check fails.
- Five of eight gate reviewers have not run; the last repairs (`8bafaf4`) and the limits (`98dcd64`) have no independent review. The order upload repairs (`f083b4e`, `7aa8b9b`) were read and merged by the delivery lead.

## Rollback

Remove the preview tag. Revision `momentum-v3-d67dc57-prod` keeps all production traffic throughout.
