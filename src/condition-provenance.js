// Where each ambient and moisture value on a job came from (ADR-0013). The client only claims a
// source; every label here is set after the server has checked the claim.

export const PROVENANCE_FIELDS = Object.freeze(["ambientRhPct", "ambientTempC", "paperMoisturePct"]);
export const CONDITION_UNITS = Object.freeze({
  runDate: "date", shift: "shift", ambientRhPct: "% RH", ambientTempC: "°C", paperMoisturePct: "%",
});
// Fields a request may claim from a stored weather observation.
export const WEATHER_CLAIM_FIELDS = Object.freeze(["ambientRhPct", "ambientTempC"]);
export const WEATHER_CLAIM_MAX_AGE_MS = 60 * 60 * 1000;

const SENSOR_SOURCES = Object.freeze({
  simulated: { provenance: "simulated_sensor", label: "Stored dataset reading, not a plant sensor" },
  live: { provenance: "plant_sensor", label: "Stored plant reading" },
});

const sourced = (field, value, source) => ({ field, value, unit: CONDITION_UNITS[field], ...source, confirmed: true });

export const operatorValue = (field, value) => sourced(field, value, {
  provenance: "operator_entry", sourceDetail: "confirmed", label: "Confirmed by operator", enteredByRole: "Supervisor session",
});
export const exampleValue = (field, value) => sourced(field, value, {
  provenance: "synthetic_example", sourceDetail: "example", label: "Example value",
});
const weatherValue = (field, value, { observationId, observedAt }) => sourced(field, value, {
  provenance: "public_weather_record", sourceDetail: "weather", label: "Public weather record, not a plant sensor",
  observationId, observedAt,
});
const seasonalMonthValue = (field, value) => sourced(field, value, {
  provenance: "dataset_seasonal", sourceDetail: "seasonal_typical", label: "Typical value for the month from the lot history",
});

async function readOrUndefined(read, signal) {
  try {
    return await read();
  } catch (error) {
    if (error?.name === "AbortError" || signal?.aborted) throw error;
    console.warn(JSON.stringify({ event: "condition_source_unconfirmed", code: error?.code ?? "UNEXPECTED_ERROR" }));
    return undefined;
  }
}

/**
 * Checks the claimed sources of the typed values. A claim that cannot be confirmed returns
 * nothing for that field, so it is recorded as the operator's confirmed value.
 */
export async function confirmClaimedSources({ conditions, claims, shift, servicePorts, now, signal }) {
  const confirmed = new Map();
  const observations = new Map();
  for (const field of WEATHER_CLAIM_FIELDS) {
    const id = claims.observationIds[field];
    if (id === undefined || typeof servicePorts?.weatherObservations?.get !== "function") continue;
    if (!observations.has(id)) {
      observations.set(id, await readOrUndefined(() => servicePorts.weatherObservations.get(id, { signal }), signal));
    }
    const observation = observations.get(id);
    if (observation && now() - Date.parse(observation.fetchedAt) < WEATHER_CLAIM_MAX_AGE_MS &&
        observation[field] === conditions[field]) {
      confirmed.set(field, weatherValue(field, conditions[field], observation));
    }
  }
  const readingFields = PROVENANCE_FIELDS.filter((field) => claims.readingIds[field] !== undefined && !confirmed.has(field));
  if (readingFields.length === 0 || typeof servicePorts?.currentConditions !== "function") return confirmed;
  const reading = await readOrUndefined(() => servicePorts.currentConditions({ shift, signal }), signal);
  const source = SENSOR_SOURCES[reading?.provenance?.source];
  if (reading?.ok !== true || !source) return confirmed;
  for (const field of readingFields) {
    if (claims.readingIds[field] === reading.provenance.readingId && reading.data?.[field] === conditions[field]) {
      confirmed.set(field, sourced(field, conditions[field], {
        ...source, sourceDetail: "sensor", observedAt: reading.provenance.timestamp,
      }));
    }
  }
  return confirmed;
}

/** One source per ambient and moisture value on the job: what the guard filled, else what was claimed and confirmed. */
export function jobConditionProvenance({ conditions, guardSources, weather, claimed = [] }) {
  return PROVENANCE_FIELDS.map((field) => {
    const value = conditions[field];
    if (guardSources[field] === "seasonal") return seasonalMonthValue(field, value);
    if (guardSources[field] === "weather") return weatherValue(field, value, weather);
    return claimed.find((entry) => entry.field === field && entry.value === value) ?? operatorValue(field, value);
  });
}
