# ADR-0013: Condition and explanation sources on the job record

Status: Proposed
Date: 2026-11-29
Author role: solutions architect
Builds on: ADR-0005 (points 1, 4 and 5)

## Context

- A job card printed "Conditions source: manual-entry; supervisor confirmed: yes" for every plan made from the web, including plans whose moisture was the pre-filled example and humidity filled from the public weather record. The card in both routes said the values were entered by the operator.
- ADR-0005 decided that each value keeps its source on the JobSheet and that a weather value is accepted as weather only when it matches a reading the server stored. Neither was built. `WeatherObservationDocSchema` exists and nothing writes it.
- When Gemini does not write the explanation, the service falls back to a summary of the model attributions. The stored job and the PDF did not say which one the reader was looking at.
- The `job_sheets` table in BigQuery is not altered (project data rules). `conditions_json` and `explanation_en` are existing columns.

## Decision

1. `conditions.conditionProvenance` on the JobSheet holds one `ProvenancedValue` each for humidity, temperature and paper moisture. It is optional, so stored jobs without it still open.
2. Only the server writes it. The client sends a claim and the server checks it:
   - `ambientRhPctObservationId`, `ambientTempCObservationId`: accepted as a public weather record when the observation is in `weather_observations`, was fetched less than 60 minutes ago and holds the same value.
   - `ambientRhPctReadingId`, `ambientTempCReadingId`, `paperMoisturePctReadingId`: accepted as a stored plant reading when the server's current reading for the shift has that ID and value. A simulated row is recorded as `simulated_sensor`, a live row as `plant_sensor`, an unverified row not at all.
   - `paperMoistureSource=example`: accepted only for the example value, as before.
   - A claim that cannot be confirmed leaves the value recorded as confirmed by the operator, who confirms the values by pressing Plan this lot (New Lot) or Confirm conditions (Arc). Arc sends no claims because it fills no value from a reading.
   A retried plan keeps the sources its lot revision was registered with.
3. A value the condition guard fills is recorded as the weather record or as the typical value for the month. `POST /jobs` requires all three values, so the screens cannot reach this today; the record stays correct for any caller of the coordinator that can.
4. Every weather reading the server fetches is written to `weather_observations` where lot revisions are enabled, and expires after 90 days. If the write fails the reading is still used; a later claim naming it cannot be confirmed.
5. The PDF and both routes word each value from the stored record. A job without the field prints that the sources were not recorded.
6. The stored explanation text states whether Gemini wrote it or it is a summary of the model attributions.
7. The request fingerprint includes the claims only when a request sends one, so earlier requests keep their identity.

## Not built here

`weather_cache/pune`, the `ConditionsSource` interface and the `USTAAD_ENABLE_CONDITION_PROVENANCE` flag from ADR-0005 are not needed for a truthful record and remain with ARC-M8. The 60-minute age limit and server-only writes replace the "current or previous cache entry" check until then.

## Consequences

- One Firestore write per weather fetch (at most one per instance every 10 minutes from the screen route, plus guard fallbacks) and one read per weather claim.
- The TTL policy on `weather_observations.expiresAt` already exists (`changes/2026-11-23-firestore-ttl-policies.md`).
- The job sheet schemas are strict, so the previous release cannot open a job that carries `conditionProvenance` or `orderLineAsRead`. After a rollback, jobs made by this release cannot be read, approved or downloaded until it is restored. Jobs made before it open on both. The release rollback plan must state this.
- One BigQuery read when a request claims a stored plant reading.
- The coordinator's simulated-sensor path (no typed values) stores no per-value sources, so a value the guard replaced there shows only in the explanation notes. No product route calls it without typed values.

## Alternatives rejected

1. **Trust the source the client sends.** Rejected: any caller could label a typed value as a weather record.
2. **Keep readings only in instance memory.** Rejected: the screen that loads the weather and the plan request can reach different instances.
3. **New columns for provenance and explanation source.** Rejected: it alters an existing table.
