# ADR-0012: Retry Vertex AI capacity refusals

Status: Proposed
Date: 2026-11-29
Related: ADR-0007 decision 7; `05-ai-design.md` section 2; spec J11, AC11.13

## Context

In single-user testing on 29 November 2026, Cloud Monitoring (`aiplatform.googleapis.com/publisher/online_serving/model_invocation_count`, project `prepagent-hack`, 05:55 to 08:20 UTC, grouped by response code) showed 12 requests to `gemini-3.5-flash` in `asia-south1` answered 429 and 124 answered 200. Server logs show order reading failing three times in a row between 07:12 and 07:20 UTC (`order_extraction_failed`, `VERTEX_GENERATION_FAILED`). The client sent each request once and discarded the HTTP status. Whether the refusals come from a project quota or from shared capacity is not established.

## Decision

- A request answered with 429 or 503 is sent again, at most twice, after about 1 s and 3 s, each wait varied by up to a quarter.
- Every request takes its own budget reservation, so the daily, session, address, minute and cost limits count what is really sent. A retry's reservation key is the first key with `.r2` or `.r3`.
- The limits on calls within an Arc turn, and the turn record's attempt count, count calls. A retry is the same call. This amends ADR-0007 decision 7.
- If the budget refuses a retry, the caller receives the Vertex refusal.
- The answer writer is not retried: spec J11 has it show the template answer instead.
- No other status or failure is retried. A cancelled request stops waiting.
- The retry lives in the call-accounting wrapper, not in the Vertex client, so no request can leave uncounted.

## Consequences

- A refused call can cost up to three requests and about 4 s more. An explanation that also fails its text checks can use up to six requests in the worst case; provider errors still end the explanation loop.
- Two fully refused typed messages use a session's six requests a minute.
- A turn record can show fewer attempts than the budget was charged; each retry is logged as `gemini_retry`.
- The offline failure-handling eval expects three router requests for 429 and 503. Its order, explanation and photo cases call the Vertex client without the wrapper; the retry on those paths is covered by `test/gemini-transient-retry.test.js`.

## Alternatives rejected

- Retrying inside the Vertex client: the budget would undercount requests.
- Counting retries in the turn's own limit: a retried router call then used up the writer's or the tool's allowance and could leave the turn unfinished.
- Another region or model: a change of data location and model acceptance, not needed to handle a refusal.
