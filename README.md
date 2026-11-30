# Momentum

**Production intelligence for corrugated manufacturing.** Momentum turns an approved purchase order into a reviewed setup recommendation and supervisor-approved production card, combining Gemini, BigQuery ML and constrained optimization.

[Open the application](https://momentum-ai.cloud.run/) · [Local setup and testing](docs/README.md) · [Approved PO fixtures](public/samples/)

## How it works

```mermaid
flowchart LR
    A[Purchase order] --> B[Gemini extraction]
    B --> C[Catalog validation]
    C --> D[Operator confirms conditions]
    D --> E[Five defect-risk estimates]
    E --> F[Constrained setting optimization]
    F --> G[Grounded explanation]
    G --> H[Draft JobSheet]
    H --> I[Supervisor approval]
    I --> J[Stored PDF job card]
```

Gemini extracts and explains. Validated application tools and BigQuery perform catalog checks, prediction, optimization and persistence. A supervisor retains the approval decision; the system does not control machinery.

## Product areas

| Area | Capability |
|---|---|
| **New Lot** | Sample purchase orders, extraction review, confirmed conditions, risk estimates, proposed settings, explanation, approval and stored card |
| **Arc** | The same preparation in a few messages, through the same backend commands; approval stays a person's tick and button |
| **Defect history and similar lots** | BigQuery queries over modeled production history |
| **Photo Diagnosis** | Gemini classification of ten approved photos, and diagnosis of a photo the user uploads; selecting a photo does not itself make a provider call |
| **Insights** | Model fit and modeled estimates for the account's latest planned lot; no annualized or measured-savings claims |

In this code, every verified Google account, on any domain, has the same features. Lots, job cards and Arc conversations are private to the account; the modeled history and the item catalog are shared. Defect history, similar lots, photo diagnosis, Arc data answers, stored condition readings and the impact summary each depend on a setting on the deployed revision. The revision serving on 29 November 2026 has them switched off and accepts gmail.com and google.com accounts only.

## Run locally

Requires Node.js 22, npm and repository access.

```sh
git clone https://github.com/SiddhantOswal/Momentum.git
cd Momentum
npm ci
npm run preview:local
```

Open `http://localhost:4173`. The ordinary preview shows honest empty states and does not invoke paid cloud services. `npm run demo:local` starts a separate, clearly labeled offline mock backup; its output is not live-cloud evidence. Setup, testing, approved fixture details and current operating boundaries are in the [repository guide](docs/README.md).

## Cloud and safety

Cloud Run hosts the application in `asia-south1`. Vertex AI Gemini handles order extraction, explanations, photo classification and Arc's messages. BigQuery and BigQuery ML hold the catalog and history and run prediction, the settings search and job-sheet storage. Cloud Storage holds approved inputs and job cards. Firestore holds the Gemini usage counters, purchase-order reviews, lot revisions and run traces.

- Settings of the serving revision on 29 November 2026: at most **4 instances**; Gemini limits of **300 attempted calls a day** (Asia/Kolkata), 20 a minute, 40 a day for one account and 120 for one address, with a daily cost cap of **₹600** and 80 calls reserved for 4 December (Singapore time). Failed or ambiguous attempts count.
- Only TEST- orders are written. Orders come from the approved samples unless order upload is switched on, which it is not until its live checks pass; photo upload has its own setting. Requests are size-checked, owned by a session and checked for origin.
- An accepted model set, the operator's confirmation and an approval audit record are required.

## Validation, Reliability & Responsible AI

Momentum is designed as a supervised industrial intelligence platform, combining real manufacturing context, predictive models, controlled recommendations and human oversight.

- **Industry-grounded foundation:** Built on a real 117-item manufacturing catalog, supplemented by modeled production history and operator-confirmed conditions. Factory-level accuracy and realized savings remain subject to field validation.

- **Transparent model evaluation:** Five models support pre-production risk assessment. They were scored on 219 modeled September 2026 lots that were not used in training; the same month informed the choice of these models, so the scores are not an independent test. Crack predictions are low confidence in all conditions and do not steer the proposed settings. Every recommendation needs approval.

- **Controlled execution and traceability:** Production inputs, recommendations and approval decisions follow a structured review workflow. Approved job records and PDF cards are stored in BigQuery and Cloud Storage; purchase-order reviews, lot revisions and run traces are kept in Firestore.

- **Evidence-based visual assessment:** In three runs from a developer machine on 30 November 2026, Gemini gave the expected label for 7 of the 10 approved reference photos each time. Ten photos are too few to call this accuracy, and it is not a claim of production-grade inspection. Learning from completed production lots is planned beyond V1.

**Our approach:** Prioritize explainability, human accountability and measurable validation as Momentum evolves toward broader industrial deployment.
