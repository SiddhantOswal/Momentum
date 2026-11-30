# Arc access for Google accounts

Momentum delivery reviewed the local changes on 29 November 2026. Cloud verification is pending.

The founders asked for one access level for all users admitted by Firebase. An eligible verified Google session receives the `manager` value in the API and can approve its own job cards. Per-email role overrides have been removed. Arc keeps the Google account's lots, jobs and turn history under its account ID. Final approval still requires the user's confirmation and the current revision fingerprint.

## Data access

| Feature | Google-account mode |
|---|---|
| Photo diagnosis | Keep uploads off until scanning, private storage and a retention policy are in place. Consent for the ten approved photos covers testing. Keep their catalog and classifier off for general sign-ins until broader permission is recorded. |
| Defect history | Keep off. The shared query returns plant run details and operator notes. Publish an approved, de-identified view or use account-owned records before enabling it. |
| Impact summary | Keep off. The shared queries include plant volumes, costs and ranked item codes. Enable an approved publishable or account-scoped summary first. |
| Similar lots | Keep off. Individual matches include lot IDs, order IDs, supplier information and notes. The planner can still build a sample card with an empty historical-evidence set. |
| Arc metrics and stored plant readings | Keep off in this mode while their sources are shared plant records. Use operator-confirmed inputs and configured public weather for conditions. |

## Candidate settings

- Set `USTAAD_AUTH_MODE=FIREBASE_SESSION`. Configure Firebase's Google provider and authorize the candidate hostname. Set `PROJECT_ID`, `USTAAD_FIREBASE_WEB_API_KEY`, `USTAAD_FIREBASE_AUTH_DOMAIN`, and `USTAAD_FIREBASE_WEB_APP_ID` for that Firebase project. Set `USTAAD_PUBLIC_ORIGIN` to the candidate's exact HTTPS origin. Use the existing runtime service account with permission to create and verify Firebase sessions.
- Clear `USTAAD_USER_ROLES` and leave `USTAAD_AUTHORIZATION_MODE` unset. Keep `USTAAD_DEMO_SESSION_SIGNING_KEY` supplied from Secret Manager as a 64-hex value. Arc uses it to derive the IP budget key even in Firebase mode. Keep the Cloud Run trusted proxy settings consistent with the ingress.
- Set `USTAAD_ENABLE_ARC`, `USTAAD_ENABLE_FIRESTORE_IDEMPOTENCY`, `USTAAD_ENABLE_DURABLE_PO_REVIEWS`, `USTAAD_ENABLE_DURABLE_TRACES`, `USTAAD_ENABLE_LOT_REVISIONS`, `USTAAD_ENFORCE_APPROVE_GUARD`, `USTAAD_ENABLE_LIVE_STORE`, `USTAAD_ENABLE_JOB_STORAGE`, `USTAAD_ENABLE_BIGQUERY_WRITES`, `USTAAD_ENABLE_APPROVAL_AUDIT` and `USTAAD_SYNTHETIC_ONLY` to `true`. Verify Firestore access and TTL policies, sample-only BigQuery and audit access, and job-card bucket access before preview.
- Set `USTAAD_ENABLE_LIVE_MODEL_CALLS`, `USTAAD_ENABLE_RISK_PREDICTION` and `USTAAD_ENFORCE_MODEL_VERSIONS` to `true`. Preserve the approved Vertex and BigQuery configuration, including `USTAAD_OPTIMIZER_CONTRACT_STATUS=approved`, `USTAAD_OPTIMIZER_CONTRACT_VERSION` and `USTAAD_OPTIMIZER_MAX_BYTES_BILLED`.
- Set `USTAAD_GEMINI_BUDGET_POLICY=budget-v2` and `GEMINI_BUDGET_LIMITS` to the approved live pool, caps and reserve window. Set `USTAAD_PITCH_RESERVE_ACCOUNTS` to the verified Google emails for the presenters, using protected deployment configuration. This controls budget eligibility only. Everyone else retains full access to their own account and uses the ordinary budget. Leave the legacy `ARC_PITCH_RESERVE_CODE` unset for Firebase-only deployments.

Reserve eligibility leaves the shared rupee cap in force. The previous release record flagged that 220 ordinary plus 80 reserved attempts at the observed ₹2.29 per attempt could exceed the ₹600 cap. Before the pitch, use a fresh conservative cost per attempt to lower the ordinary allowance or obtain approval for a higher cap. Check that preceding traffic leaves enough budget for the planned calls. Raising the cap requires a cost approval.

## Preview and rollback

After approval, build a release image and deploy a tagged Cloud Run candidate using `--no-traffic`. Verify a signed-in sample run through Arc, human approval and PDF download with a dedicated account, then verify another account cannot access the turn or card. Verify the reserve configuration and availability separately. Keep the serving revision available for rollback. If production traffic is later moved and a rollback is needed, restore traffic to the prior verified revision. No cloud settings or revisions changed for this record.
