# ADR-0020: Reading uploaded purchase orders

Status: Accepted. The upload gate stays closed until the checks in ARC-FIN-ORD-01 pass.
Date: 2026-11-30
Author role: solutions architect
Related: ADR-0003, ADR-0004, ADR-0014 (replaces item 8), ADR-0018.

## Context

Owner decision of 30 November 2026: a signed-in account may upload its own purchase order as a PDF or JPEG and have Gemini read it. Until now every file outside the five approved samples was refused before any charge (`src/commands/purchase-order-upload.js`).

## Decision

1. The gate opens only when `USTAAD_ENABLE_ORDER_UPLOAD=true`, sign-in is Google accounts (`USTAAD_AUTH_MODE=FIREBASE_SESSION`), durable PO reviews are on, the shared upload limit is configured and the existing test-order restrictions are on. Otherwise only the samples are read.
2. One daily limit per account covers photos and purchase orders together (`photoUploads.perSessionPerDay`, 5). The same file sent again on the same day is not counted again. The order is counted before it is stored or sent to Gemini.
3. An uploaded order is stored at `uploads/<account>/<date>/<name from the content>`, so the 30 day deletion rule on `uploads/` applies and sending the same file again writes no further object. A JPEG is rebuilt without location, camera details and comments before it is stored or sent. A PDF is stored as sent. Samples keep their `orders/` prefix. The response names no storage object.
4. The operator enters the order ID, paper type and supplier. In the live service the ID starts with `TEST-` and is checked before the order is counted. It must equal the printed PO number, or `TEST-` followed by it.
5. Planning an uploaded order needs its stored review. Without one the planner would read the file again, outside the daily limit, so it is refused.
6. An item that is not in the catalog stops at review. A catalog item continues to planning, review and the human approval, which do not change.
7. Arc has no file intake and still confirms and plans sample orders only.

## Protection of uploaded files

| Concern | Handling |
|---|---|
| Access | Private bucket, written by the service account. No route returns a stored file. Reviews are readable by their owner only |
| Retention | Deleted after 30 days by the bucket lifecycle rule; recoverable for 7 more days (soft delete) |
| File type | PDF or JPEG by content, at most 10 MiB; JPEG at most 40 million pixels and 8,192 pixels a side |
| Photo metadata | Removed from a JPEG, including its rotation mark. Metadata inside a PDF is kept |
| Refused uploads | A file refused after reading stays until the 30 day rule removes it |
| Malicious content | The file is stored and passed to Gemini. The server does not open or render a PDF, and nobody is served the file. No malware scan is run |
| Instructions inside a file | The extraction prompt treats the document as data; the response is a fixed schema with at most 100 lines; the call has no tools; matching, planning and approval run in code |

## Alternatives

- A separate order limit. Rejected: it needs a change to the budget store and a second number to explain.
- Scanning with an external service. Rejected for this release: no component opens or serves the file.
- Keeping uploaded orders in memory only. Rejected: Gemini reads from Cloud Storage today and a second request path would need its own tests.

## Open risks

- PDF page count is not limited, so the 10 MiB size limit is the only bound on the input of one call. The daily Gemini cost cap bounds the total.
- Reading the same file again calls Gemini again and counts against the Gemini call limits, not the upload limit.
- A malware scan is needed before any route serves an uploaded file or any component parses it.

## Rollback

Unset `USTAAD_ENABLE_ORDER_UPLOAD`. Stored objects expire under the lifecycle rule.
