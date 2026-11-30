import { randomUUID } from "node:crypto";
import weatherConfig from "../config/weather.json" with { type: "json" };
import { isWithinRange } from "./condition-guard.js";
import { STATE_SCHEMA_VERSION } from "./state-schemas.js";

const KEPT_MS = 90 * 24 * 60 * 60 * 1000;

function observationDocument(reading, observationId, at) {
  const fetchedAt = new Date(at).toISOString();
  return {
    schemaVersion: STATE_SCHEMA_VERSION,
    createdAt: fetchedAt, updatedAt: fetchedAt, expiresAt: new Date(at + KEPT_MS).toISOString(),
    observationId,
    observedAt: reading.observedAt,
    fetchedAt,
    locationName: "Pune",
    latitude: weatherConfig.location.latitude,
    longitude: weatherConfig.location.longitude,
    ambientRhPct: reading.ambientRhPct,
    ambientTempC: reading.ambientTempC,
    withinModelRange: ["ambientRhPct", "ambientTempC"].every((field) => isWithinRange(field, reading[field])),
    provider: "google-maps-platform-weather",
    provenance: "public_weather_record",
    label: "Public weather record, not a plant sensor.",
  };
}

/**
 * Gives every reading an observation ID and stores it, so a job can name the reading a value came
 * from. A failed write does not withhold the reading; a later claim naming it is not confirmed.
 */
export function recordWeatherObservations(provider, { store, now = Date.now, newId = randomUUID } = {}) {
  if (!provider) return undefined;
  return async (options = {}) => {
    const reading = await provider(options);
    if (!reading?.ok) return reading;
    const observationId = newId();
    if (store) {
      try {
        await store.create(observationDocument(reading, observationId, now()), { signal: options.signal });
      } catch (error) {
        if (options.signal?.aborted) throw error;
        console.warn(JSON.stringify({ event: "weather_observation_not_stored", code: error?.code ?? "UNEXPECTED_ERROR" }));
      }
    }
    return { ...reading, observationId };
  };
}
