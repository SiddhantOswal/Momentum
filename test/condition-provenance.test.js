// The job record says where each condition value came from, and whether Gemini wrote the explanation.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { mapJobSheetFromBigQuery, mapJobSheetToBigQuery } from "../src/bigquery-mapper.js";
import { planLot } from "../src/commands/plan-lot.js";
import { createConditionGuard, seasonalValue } from "../src/condition-guard.js";
import { createFirestoreLotStore } from "../src/google-cloud/firestore-lot-store.js";
import { fromFirestoreFields } from "../src/google-cloud/firestore-rest.js";
import { createFirestoreWeatherStore } from "../src/google-cloud/firestore-weather-store.js";
import { createHackathonDemoAuthenticator } from "../src/hackathon-demo-auth.js";
import { createJobCoordinator } from "../src/job-coordinator.js";
import { createPersistableJobCreator } from "../src/job-draft-persistence.js";
import { renderJobSheetPdf } from "../src/job-sheet-pdf.js";
import { revisionFingerprint } from "../src/revision-fingerprint.js";
import { JobSheetSchema } from "../src/schemas.js";
import { createTraceRegistry } from "../src/trace-registry.js";
import { createConfiguredServicePorts } from "../src/service-ports.js";
import { recordWeatherObservations } from "../src/weather-observations.js";
import { createFakeFirestore } from "./fixtures/fake-firestore.js";
import { fakeFirestore } from "./fixtures/fake-firestore-transactions.js";
import { jobSheetFixture } from "./fixtures/job-sheet.js";
import { pdfText } from "./helpers/pdf-text.js";

const purchaseOrder = await readFile(new URL("./fixtures/synthetic_POs/PO1_ClientA_single_B1047.pdf", import.meta.url));
const authenticator = createHackathonDemoAuthenticator({
  mode: "HACKATHON_DEMO", signingKey: "a".repeat(64), syntheticOnly: true, auditEnabled: true,
});
const AUDIENCE = "https://momentum.example";
const OBSERVATION_ID = "11111111-2222-4333-8444-555555555555";
const OBSERVED_AT = "2026-11-29T07:00:00.000Z";
const NOW = Date.parse("2026-11-29T07:05:00.000Z");

const storedReading = {
  observationId: OBSERVATION_ID, observedAt: OBSERVED_AT, fetchedAt: "2026-11-29T07:01:00.000Z",
  ambientRhPct: 64, ambientTempC: 26,
};
const plantReading = (source) => ({
  ok: true,
  data: { runDate: "2026-10-14", shift: "DAY", ambientRhPct: 64, ambientTempC: 26, paperMoisturePct: 8.5 },
  provenance: { readingId: "READ-1", timestamp: "2026-10-14T05:00:00.000Z", source },
});

function jobFields(overrides = {}) {
  return {
    file: new File([purchaseOrder], "order.pdf", { type: "application/pdf" }),
    orderId: "TEST-PO-1", paperType: "VIRGIN", paperSupplier: "SUPPLIER-TEST",
    confirmedItemCode: "SKU-TEST-42", confirmedQuantity: "100", confirmedLineIndex: "1",
    shift: "DAY", runDate: "2026-10-15", ambientRhPct: "64", ambientTempC: "26", paperMoisturePct: "8.5",
    conditionsConfirmed: "true", sfSpeedMpm: "40", rollTempC: "165", gumApplication: "MED", gumViscositySec: "40",
    pastingPressure: "MED", dryingHours: "6", printSpeedSpm: "50",
    ...overrides,
  };
}

async function planned(fields, { observation = storedReading, reading, servicePorts } = {}) {
  const firestore = fakeFirestore();
  const store = createFirestoreLotStore({ projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token" });
  const seen = [];
  const result = await planLot({ fields: jobFields(fields), idempotencyKey: "source-key-0001" }, {
    principal: authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal,
    signal: new AbortController().signal,
    submitJob: async (input) => {
      seen.push(input);
      return { ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId } };
    },
    liveStore: { publish: async () => {} }, hackathonAuth: { enabled: true }, demoMode: false, executionMode: "offline",
    purchaseOrderPolicy: { acceptRealOrders: false, extractionAdapterConfigured: false, syntheticOnly: false },
    lotRevisions: { enabled: true, enforceGuard: false, store },
    servicePorts: servicePorts ?? {
      weatherObservations: { get: async (id) => (observation && id === observation.observationId ? observation : null) },
      currentConditions: async () => reading ?? { ok: false },
    },
    now: () => NOW,
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  const [name] = [...firestore.docs.keys()].filter((key) => key.includes("/lot_revisions/"));
  return {
    sent: seen[0].request.conditionProvenance,
    frozen: fromFirestoreFields(firestore.docs.get(name).fields).conditions,
    identity: seen[0].identity,
  };
}
const sources = (list) => Object.fromEntries(list.map(({ field, provenance }) => [field, provenance]));
const ALL_OPERATOR = { ambientRhPct: "operator_entry", ambientTempC: "operator_entry", paperMoisturePct: "operator_entry" };

test("typed values are recorded as confirmed by the operator", async () => {
  const { sent, frozen } = await planned({});
  assert.deepEqual(sources(sent), ALL_OPERATOR);
  assert.ok(sent.every((entry) => entry.label === "Confirmed by operator" && entry.confirmed === true));
  assert.deepEqual(sent, frozen.filter((entry) => !["runDate", "shift"].includes(entry.field)));
});

test("the moisture example is recorded as an example", async () => {
  const { sent } = await planned({ paperMoisturePct: "7.3", paperMoistureSource: "example" });
  const moisture = sent.find((entry) => entry.field === "paperMoisturePct");
  assert.deepEqual([moisture.provenance, moisture.label], ["synthetic_example", "Example value"]);
});

test("a stored weather reading is recorded as a public weather record, on the job and on the lot", async () => {
  const { sent, frozen } = await planned({ ambientRhPctObservationId: OBSERVATION_ID, ambientTempCObservationId: OBSERVATION_ID });
  for (const list of [sent, frozen]) {
    const humidity = list.find((entry) => entry.field === "ambientRhPct");
    assert.deepEqual(
      [humidity.provenance, humidity.sourceDetail, humidity.observationId, humidity.observedAt, humidity.label],
      ["public_weather_record", "weather", OBSERVATION_ID, OBSERVED_AT, "Public weather record, not a plant sensor"],
    );
    assert.equal(sources(list).paperMoisturePct, "operator_entry");
  }
});

test("a weather claim the server cannot confirm is recorded as the operator's value", async (t) => {
  const claim = { ambientRhPctObservationId: OBSERVATION_ID };
  const cases = {
    "an unknown observation": [{ ambientRhPctObservationId: "99999999-2222-4333-8444-555555555555" }, {}],
    "a changed value": [{ ...claim, ambientRhPct: "65" }, {}],
    "a reading over an hour old": [claim, { observation: { ...storedReading, fetchedAt: "2026-11-29T05:59:00.000Z" } }],
    "no stored readings": [claim, { observation: null }],
  };
  for (const [name, [fields, options]] of Object.entries(cases)) {
    await t.test(name, async () => assert.deepEqual(sources((await planned(fields, options)).sent), ALL_OPERATOR));
  }
});

test("a stored plant reading keeps its simulated or live label, and an unverified or changed one does not", async () => {
  const claim = { ambientRhPctReadingId: "READ-1", paperMoisturePctReadingId: "READ-1" };
  const simulated = (await planned(claim, { reading: plantReading("simulated") })).sent;
  assert.deepEqual(sources(simulated), { ambientRhPct: "simulated_sensor", ambientTempC: "operator_entry", paperMoisturePct: "simulated_sensor" });
  const humidity = simulated.find((entry) => entry.field === "ambientRhPct");
  assert.deepEqual([humidity.label, humidity.observedAt], ["Stored dataset reading, not a plant sensor", "2026-10-14T05:00:00.000Z"]);
  assert.equal(sources((await planned(claim, { reading: plantReading("live") })).sent).ambientRhPct, "plant_sensor");
  assert.deepEqual(sources((await planned(claim, { reading: plantReading("unverified") })).sent), ALL_OPERATOR);
  assert.equal(sources((await planned({ ...claim, ambientRhPct: "70" }, { reading: plantReading("simulated") })).sent).ambientRhPct, "operator_entry");
  assert.deepEqual(sources((await planned({ ambientRhPctReadingId: "READ-2" }, { reading: plantReading("simulated") })).sent), ALL_OPERATOR);
});

test("a source claim changes the request identity and a request without one keeps its identity", async () => {
  const plain = (await planned({})).identity.fingerprint;
  assert.equal((await planned({ paperMoistureSource: "confirmed" })).identity.fingerprint, plain);
  assert.notEqual((await planned({ ambientRhPctObservationId: OBSERVATION_ID })).identity.fingerprint, plain);
});

async function prepared({ manualConditions, conditionProvenance, explanationSource, guard } = {}) {
  const ports = {
    extractOrder: async () => ({ ok: true, orderProfile: jobSheetFixture.order, missingFields: [], needsClarification: false }),
    currentConditions: async () => { throw new Error("manual conditions bypass the sensor lookup"); },
    predictRisk: async () => ({ ok: true, ...jobSheetFixture.baseline.risk }),
    optimizeRisk: async () => ({ ok: true, baseline: jobSheetFixture.baseline, best: jobSheetFixture.recommended, changes: [], savings: jobSheetFixture.savings }),
    findSimilarRuns: async () => ({ ok: true, evidence: [] }),
    explainRisk: async () => ({ ok: true, explanation: "Synthetic explanation from the test service.", ...(explanationSource ? { source: explanationSource } : {}) }),
  };
  const result = await createJobCoordinator({
    services: ports, traceRegistry: createTraceRegistry(), plantId: "PLANT-01",
    ...(guard ? { conditionGuard: guard } : {}),
  })({
    file: { arrayBuffer: async () => new ArrayBuffer(1) },
    operatorFields: { orderId: jobSheetFixture.order.orderId, paperType: jobSheetFixture.order.paperType, paperSupplier: jobSheetFixture.order.paperSupplier },
    operatorItemConfirmation: { itemCode: jobSheetFixture.order.itemCode, quantity: jobSheetFixture.order.quantity },
    shift: "DAY", levers: jobSheetFixture.baseline.levers, conditionsConfirmed: true,
    manualConditions: manualConditions ?? { runDate: "2026-07-14", shift: "DAY", ambientRhPct: 86, ambientTempC: 26, paperMoisturePct: 10.8 },
    ...(conditionProvenance ? { conditionProvenance } : {}),
  });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  return result.jobSheet;
}

const example = {
  field: "paperMoisturePct", value: 10.8, unit: "%", provenance: "synthetic_example", sourceDetail: "example",
  label: "Example value", confirmed: true,
};

test("the job sheet holds one source for each of the three condition values", async () => {
  const sheet = await prepared({ conditionProvenance: [example] });
  assert.deepEqual(sheet.conditions.conditionProvenance.map((entry) => [entry.field, entry.value, entry.provenance]), [
    ["ambientRhPct", 86, "operator_entry"], ["ambientTempC", 26, "operator_entry"], ["paperMoisturePct", 10.8, "synthetic_example"],
  ]);
});

test("a value the guard filled is recorded as the month's typical value or the weather record", async () => {
  const blank = { runDate: "2026-07-14", shift: "DAY", ambientTempC: 26, paperMoisturePct: 10.8 };
  const seasonal = (await prepared({ manualConditions: blank, guard: createConditionGuard() })).conditions.conditionProvenance[0];
  assert.deepEqual([seasonal.provenance, seasonal.value, seasonal.label],
    ["dataset_seasonal", seasonalValue("ambientRhPct", 7), "Typical value for the month from the lot history"]);
  const guard = createConditionGuard({ weatherProvider: async () => ({ ok: true, ...storedReading }) });
  const weather = (await prepared({ manualConditions: blank, guard })).conditions.conditionProvenance[0];
  assert.deepEqual([weather.provenance, weather.value, weather.observationId, weather.observedAt],
    ["public_weather_record", 64, OBSERVATION_ID, OBSERVED_AT]);
});

test("the stored explanation says whether Gemini wrote it", async () => {
  assert.match((await prepared({ explanationSource: "bigquery-ml-and-gemini" })).explanation,
    /Gemini wrote the explanation that follows\. Synthetic explanation/);
  assert.match((await prepared({ explanationSource: "bigquery-ml-attribution-summary" })).explanation,
    /Gemini did not write this explanation; it summarizes the model attributions\. Synthetic explanation/);
});

const sheetWith = (conditionProvenance) => ({
  ...jobSheetFixture,
  conditions: { ...jobSheetFixture.conditions, conditionSource: "manual-entry", supervisorConfirmed: true, ...(conditionProvenance ? { conditionProvenance } : {}) },
});
const entry = (field, value, provenance, label, extra = {}) => ({
  field, value, unit: field === "ambientTempC" ? "°C" : field === "ambientRhPct" ? "% RH" : "%",
  provenance, sourceDetail: "confirmed", label, confirmed: true, ...extra,
});

test("the card prints where each value came from", async () => {
  const text = pdfText(await renderJobSheetPdf(sheetWith([
    entry("ambientRhPct", 50, "public_weather_record", "Public weather record, not a plant sensor", { observationId: OBSERVATION_ID, observedAt: OBSERVED_AT }),
    entry("ambientTempC", 28, "operator_entry", "Confirmed by operator"),
    entry("paperMoisturePct", 9, "synthetic_example", "Example value"),
  ])));
  assert.match(text, /Humidity source: Public weather record, not a plant sensor \(observed 2026-11-29 07:00 UTC\)/);
  assert.match(text, /Temperature source: Confirmed by operator/);
  assert.match(text, /Paper moisture source: Example value, not measured/);
  assert.match(text, /Conditions confirmed before planning: yes/);
  assert.doesNotMatch(text, /manual-entry|supervisor confirmed/);
});

test("a stored job without value sources says they were not recorded", async () => {
  // Jobs stored before sources carried either the manual-entry marker or nothing.
  for (const sheet of [sheetWith(), jobSheetFixture]) {
    const text = pdfText(await renderJobSheetPdf(sheet));
    assert.match(text, /Source of each condition value: not recorded/);
    assert.doesNotMatch(text, /supervisor confirmed/);
  }
});

test("the sources survive storage and a stored job without them still opens", () => {
  const sheet = sheetWith([entry("ambientTempC", 28, "operator_entry", "Confirmed by operator")]);
  for (const value of [sheet, sheetWith()]) {
    const row = mapJobSheetToBigQuery(JobSheetSchema.parse(value), {
      createdAt: "2026-11-29T07:00:00.000Z", plantId: "PLANT-01", currency: "INR", savingsCost: 1,
      approvedAt: null, cardUri: null,
    });
    assert.deepEqual(mapJobSheetFromBigQuery(row).conditions, value.conditions);
  }
});

test("every weather reading fetched is stored with its own ID and can be read back", async () => {
  const firestore = createFakeFirestore();
  const store = createFirestoreWeatherStore({ projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token" });
  const provider = recordWeatherObservations(
    async () => ({ ok: true, ambientRhPct: 64, ambientTempC: 26, observedAt: OBSERVED_AT }),
    { store, now: () => NOW, newId: () => OBSERVATION_ID },
  );
  const reading = await provider();
  assert.equal(reading.observationId, OBSERVATION_ID);
  const stored = await store.get(OBSERVATION_ID);
  assert.deepEqual(
    [stored.ambientRhPct, stored.ambientTempC, stored.observedAt, stored.fetchedAt, stored.expiresAt, stored.withinModelRange],
    [64, 26, OBSERVED_AT, new Date(NOW).toISOString(), "2027-02-27T07:05:00.000Z", true],
  );
  assert.equal(await store.get("99999999-2222-4333-8444-555555555555"), null);
});

test("a weather reading is still used when it cannot be stored", async () => {
  const provider = recordWeatherObservations(
    async () => ({ ok: true, ambientRhPct: 64, ambientTempC: 26, observedAt: OBSERVED_AT }),
    { store: { create: async () => { throw new Error("offline"); } } },
  );
  const reading = await provider();
  assert.deepEqual([reading.ok, reading.ambientRhPct, typeof reading.observationId], [true, 64, "string"]);
  assert.equal(recordWeatherObservations(undefined, {}), undefined);
});

test("a retried plan sends the sources its revision was registered with", async () => {
  const firestore = fakeFirestore();
  const store = createFirestoreLotStore({ projectId: "prepagent-hack", fetchImpl: firestore.fetchImpl, tokenProvider: async () => "token" });
  const principal = authenticator.authenticate(authenticator.issue(AUDIENCE), AUDIENCE).principal;
  const sent = [];
  const plan = (at, fail) => planLot({ fields: jobFields({ ambientRhPctObservationId: OBSERVATION_ID }), idempotencyKey: "source-retry-01" }, {
    principal, signal: new AbortController().signal,
    submitJob: async (input) => {
      sent.push(sources(input.request.conditionProvenance).ambientRhPct);
      return fail ? { ok: false, error: { code: "SERVICE_UNAVAILABLE", message: "No model." } }
        : { ok: true, durable: true, jobSheet: { ...structuredClone(jobSheetFixture), jobId: input.identity.jobId } };
    },
    liveStore: { publish: async () => {} }, hackathonAuth: { enabled: true }, demoMode: false, executionMode: "offline",
    purchaseOrderPolicy: { acceptRealOrders: false, extractionAdapterConfigured: false, syntheticOnly: false },
    lotRevisions: { enabled: true, enforceGuard: false, store },
    servicePorts: { weatherObservations: { get: async () => storedReading } },
    now: () => at,
  });
  assert.equal((await plan(NOW, true)).ok, false);
  const retried = await plan(NOW + 2 * 60 * 60 * 1000, false);
  assert.equal(retried.ok, true, JSON.stringify(retried.error));
  assert.deepEqual(sent, ["public_weather_record", "public_weather_record"]);
  const [name] = [...firestore.docs.keys()].filter((key) => key.includes("/lot_revisions/"));
  const stored = fromFirestoreFields(firestore.docs.get(name).fields);
  assert.equal(stored.revisionFingerprint, revisionFingerprint({
    jobSheet: { ...structuredClone(jobSheetFixture), jobId: stored.jobId }, lotId: stored.lotId, number: stored.number,
    requestFingerprint: stored.requestFingerprint, conditions: stored.conditions,
  }), "the fingerprint covers the conditions the lot holds");
});

test("a source that cannot be read leaves the value as the operator's", async () => {
  const unreadable = async () => { throw new Error("offline"); };
  const { sent } = await planned(
    { ambientRhPctObservationId: OBSERVATION_ID, paperMoisturePctReadingId: "READ-1" },
    { servicePorts: { weatherObservations: { get: unreadable }, currentConditions: unreadable } },
  );
  assert.deepEqual(sources(sent), ALL_OPERATOR);
});

test("the draft creator hands the sources to the coordinator", async () => {
  let received;
  const create = createPersistableJobCreator({
    prepareJob: async (input) => { received = input.conditionProvenance; return { ok: false }; },
    createDraftJobSheet: async () => ({}), draftPersistenceEnabled: true, plantId: "PLANT-01",
  });
  await create({ jobId: "JOB-1", request: { conditionProvenance: [example] } });
  assert.deepEqual(received, [example]);
});

test("weather readings are stored where lot records are enabled", () => {
  const configured = (env) => createConfiguredServicePorts({
    env: { PROJECT_ID: "prepagent-hack", WEATHER_API_KEY: "test-key", ...env }, tokenProvider: async () => "token",
  });
  assert.equal(typeof configured({ USTAAD_ENABLE_LOT_REVISIONS: "true" }).weatherObservations?.create, "function");
  assert.equal(configured({}).weatherObservations, undefined);
  assert.equal(typeof configured({}).weatherProvider, "function");
});

test("the configured weather provider writes each reading it fetches", async () => {
  const written = [];
  const ports = createConfiguredServicePorts({
    env: { PROJECT_ID: "prepagent-hack", WEATHER_API_KEY: "test-key", USTAAD_ENABLE_LOT_REVISIONS: "true" },
    tokenProvider: async () => "token",
    fetchImpl: async (url, options = {}) => {
      if (String(url).startsWith("https://weather.")) {
        return Response.json({ currentTime: OBSERVED_AT, relativeHumidity: 64, temperature: { degrees: 26, unit: "CELSIUS" } });
      }
      written.push(`${options.method} ${new URL(url).pathname}`);
      return Response.json({ error: { status: "UNAVAILABLE" } }, { status: 503 });
    },
  });
  assert.equal((await ports.weatherProvider()).ok, true);
  assert.equal(written.length, 1);
  assert.match(written[0], /^POST .*\/weather_observations$/);
});
