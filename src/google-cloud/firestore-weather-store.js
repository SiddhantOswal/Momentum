/**
 * Weather readings the server fetched, in `weather_observations/{observationId}` (ADR-0013). Only
 * the server writes them. An unreadable or unanswered request is SERVICE_UNAVAILABLE.
 */

import { createCloudRunAccessTokenProvider } from "./bigquery-read-client.js";
import {
  createFirestoreRestClient,
  encodeDocument,
  FirestoreRestError,
  parseDocument,
  readJson,
} from "./firestore-rest.js";
import { BASE_TIMESTAMP_FIELDS, WeatherObservationDocSchema } from "../state-schemas.js";

export const WEATHER_OBSERVATION_COLLECTION = "weather_observations";
const TIMESTAMP_FIELDS = [...BASE_TIMESTAMP_FIELDS, "observedAt", "fetchedAt"];
const OBSERVATION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function unavailable(message) {
  return new FirestoreRestError("SERVICE_UNAVAILABLE", message);
}

export function createFirestoreWeatherStore({
  projectId,
  database = "(default)",
  fetchImpl = fetch,
  tokenProvider,
  timeoutMs = 5000,
} = {}) {
  const firestore = createFirestoreRestClient({ projectId, database, fetchImpl });
  const provideToken = tokenProvider ?? createCloudRunAccessTokenProvider({ fetchImpl });
  const collectionUrl = `${firestore.documentsUrl}/${WEATHER_OBSERVATION_COLLECTION}`;
  const documentName = (id) => `${firestore.databaseName}/documents/${WEATHER_OBSERVATION_COLLECTION}/${id}`;

  async function call(url, { method, body, signal } = {}) {
    const bounded = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
      : AbortSignal.timeout(timeoutMs);
    let token;
    try {
      token = await provideToken({ signal: bounded });
    } catch (error) {
      if (signal?.aborted) throw error;
      token = undefined;
    }
    if (typeof token !== "string" || token.length === 0) {
      throw new FirestoreRestError("CLOUD_IDENTITY_UNAVAILABLE", "Cloud Run workload identity is unavailable.");
    }
    try {
      const response = await firestore.send(url, { method, body, token, signal: bounded });
      return { status: response.status, ok: response.ok, payload: await readJson(response) };
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof FirestoreRestError) throw error;
      throw unavailable("Cloud Firestore did not answer in time.");
    }
  }

  return Object.freeze({
    async create(observation, { signal } = {}) {
      const fields = encodeDocument(WeatherObservationDocSchema, observation, { timestamps: TIMESTAMP_FIELDS });
      const id = observation.observationId;
      const written = await call(`${collectionUrl}?documentId=${encodeURIComponent(id)}`, {
        method: "POST", body: JSON.stringify({ fields }), signal,
      });
      if (!written.ok || written.payload?.name !== documentName(id)) {
        throw unavailable("Firestore did not store the weather observation.");
      }
    },

    /** Returns null only when Firestore says the observation does not exist. */
    async get(observationId, { signal } = {}) {
      if (typeof observationId !== "string" || !OBSERVATION_ID_PATTERN.test(observationId)) return null;
      const read = await call(`${collectionUrl}/${encodeURIComponent(observationId)}`, { signal });
      if (read.status === 404) return null;
      if (!read.ok || read.payload?.name !== documentName(observationId)) {
        throw unavailable("Firestore did not return the weather observation.");
      }
      return parseDocument(WeatherObservationDocSchema, read.payload);
    },
  });
}
