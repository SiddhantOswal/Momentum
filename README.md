# Momentum

**Supervised production preparation for corrugated packaging.** Momentum takes a purchase order to an approved job card: it reads the order, checks it against the item catalog, estimates defect risk, proposes machine settings and waits for a person to approve.

[Open the application](https://momentum-ai.cloud.run/) · [Repository guide](https://github.com/SiddhantOswal/Momentum/blob/v3/docs/README.md) · [Sample purchase orders](https://github.com/SiddhantOswal/Momentum/tree/v3/public/samples)

The deployed application is built from the [`v3`](https://github.com/SiddhantOswal/Momentum/tree/v3) branch, which this page describes.

## How a job is prepared

```mermaid
flowchart LR
    A[Purchase order] --> B[Gemini reads it]
    B --> C[Catalog check]
    C --> D[Operator confirms conditions]
    D --> E[Five defect-risk estimates]
    E --> F[Constrained settings search]
    F --> G[Grounded explanation]
    G --> H[Draft job sheet]
    H --> I{Person approves}
    I --> J[Stored PDF job card]
```

Gemini reads and explains. Catalog checks, prediction, the settings search, costs and approval run in code and SQL. Momentum does not control machinery.

## What is in the product

| Area | What it does |
|---|---|
| **New Lot** | Sample or uploaded purchase order, extraction review, confirmed conditions, risk estimates, proposed settings, explanation, approval and job card |
| **Arc** | The same preparation and data questions in a few messages, through the same backend commands. Arc has no approval tool |
| **Insights** | Planned lots, model fit, modeled history and a page summary |
| **Photo Diagnosis** | Gemini classification of ten approved defect photos |

Any verified Google account can sign in. Lots, job cards and Arc conversations are private to that account; the item catalog and modeled history are shared.

## Architecture

```mermaid
flowchart TB
    U[Browser] -->|Google sign-in| F[Firebase Authentication]
    U --> R[Cloud Run, asia-south1]
    R --> V[Gemini on Vertex AI]
    R --> BQ[BigQuery and BigQuery ML]
    R --> FS[Firestore]
    R --> S[Cloud Storage]
    R --> SM[Secret Manager]
```

| Service | Use |
|---|---|
| **Gemini on Vertex AI** | Gemini 3.5 Flash reads orders, explains recommendations, classifies photos and writes Arc's answers and summaries. Flash-Lite routes typed Arc messages |
| **BigQuery and BigQuery ML** | Catalog, modeled history, five defect models, settings search and job sheets |
| **Cloud Run** | Web application and API |
| **Firebase Authentication** | Google sign-in |
| **Firestore** | Order reviews, lot revisions, run traces, Arc sessions, duplicate-request protection and Gemini usage limits |
| **Cloud Storage** | Orders, photos and PDF job cards |
| **Secret Manager** | Keys used by the service |
| **Cloud Build** | Container images |

## Models and evidence

The history is **modeled on a real 117-item manufacturing catalog**. It is not a set of measured factory outcomes.

One BigQuery ML boosted-tree model per defect was trained on lots before July 2026 and scored on 219 modeled September 2026 lots held out from training. That month also informed the choice of models, so this is not an independent test.

| Defect | September R² | Use |
|---|---|---|
| Print | 0.640 | Settings search |
| Delamination | 0.519 | Settings search |
| Warp | 0.468 | Settings search |
| Strength | 0.388 | Settings search |
| Crack | 0.108 | Advisory only, shown as low confidence |

Details are in the [model card](https://github.com/SiddhantOswal/Momentum/blob/v3/docs/evidence/model-card-v2.md).

For photos, three runs from a developer machine on 30 November 2026 each returned the expected label for 7 of the 10 approved images. Ten photos are too few to state an accuracy.

## Safeguards and limits

- A person approves every job card, and the approval records the signed-in account.
- Only `TEST-` orders are written.
- Order, document and photo content is treated as untrusted input.
- Uploaded files are deleted after 30 days.
- Gemini use has per-account, per-address and daily limits, including a daily cost cap.
- Conditions are typed by the operator or taken from a public weather record or a stored simulated reading, and each source is recorded. Arc's moisture field starts at an example value. No physical sensor is connected.
- Risk and cost figures are model estimates, not measured savings.
- Diagnosis of a user's own photo is switched off in the deployed application.
- Factory validation has not been done.

## Run locally

Requires Node.js 22 and npm.

```sh
git clone --branch v3 https://github.com/SiddhantOswal/Momentum.git
cd Momentum
npm ci
npm run preview:local
```

Open `http://localhost:4173`. The preview shows empty states and makes no paid cloud calls. `npm run demo:local` runs an offline walkthrough with labelled mock outputs.

```sh
npm test
npm run test:acceptance
npm run test:ui
```

Setup, test fixtures and operating boundaries are in the [repository guide](https://github.com/SiddhantOswal/Momentum/blob/v3/docs/README.md).
