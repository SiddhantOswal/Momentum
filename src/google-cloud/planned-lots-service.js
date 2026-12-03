import { readFileSync } from "node:fs";
import { z } from "zod";
import { CurrencySchema, DateSchema } from "../schemas.js";
import { createSharedReads } from "../shared-read.js";
import { BigQueryReadError } from "./bigquery-read-client.js";

// The SQL asks for one row more than this, so a longer list is refused rather than cut short.
export const PLANNED_LOT_ROW_LIMIT = 1000;
const COLUMNS = Object.freeze([
  "job_id", "run_date", "quantity", "entered_scrap_kg", "momentum_scrap_kg", "savings_kg", "savings_cost", "currency",
]);
const JobPrefixSchema = z.string().regex(/^JOB-(?:USER|HACK)-[a-f0-9]{32}-$/);
const kg = z.coerce.number().finite().nonnegative();
const RowSchema = z.object({
  jobId: z.string().min(1).max(120),
  runDate: DateSchema,
  quantity: z.coerce.number().int().positive(),
  enteredScrapKg: kg,
  momentumScrapKg: kg,
  savingsKg: z.coerce.number().finite(),
  savingsCost: z.coerce.number().finite(),
  currency: CurrencySchema,
}).strict();

const invalid = (message) => new BigQueryReadError("PLANNED_LOTS_ROW_INVALID", message);

function rowsFrom(result, jobPrefix) {
  const fields = result?.schema?.fields;
  if (!Array.isArray(fields) || fields.length !== COLUMNS.length ||
      fields.some((field, index) => field.name !== COLUMNS[index])) {
    throw new BigQueryReadError("PLANNED_LOTS_SCHEMA_MISMATCH", "The planned lots query returned an unexpected result schema.");
  }
  const rows = result.rows ?? [];
  if (rows.length > PLANNED_LOT_ROW_LIMIT) {
    throw new BigQueryReadError("PLANNED_LOTS_TOO_MANY", "The account has more stored job sheets than the page reads.");
  }
  return rows.map((row) => {
    if (!Array.isArray(row.f) || row.f.length !== COLUMNS.length) throw invalid("The planned lots query returned an invalid row.");
    const [jobId, runDate, quantity, enteredScrapKg, momentumScrapKg, savingsKg, savingsCost, currency] = row.f.map((cell) => cell?.v);
    // A null would pass as zero after coercion.
    if (row.f.some((cell) => cell?.v === null || cell?.v === undefined)) throw invalid("A stored job sheet lacks a planned figure.");
    const parsed = RowSchema.safeParse({ jobId, runDate, quantity, enteredScrapKg, momentumScrapKg, savingsKg, savingsCost, currency });
    if (!parsed.success || !parsed.data.jobId.startsWith(jobPrefix)) throw invalid("The planned lots query returned an invalid row.");
    return parsed.data;
  });
}

/**
 * One account's stored job sheets on its latest run dates, one row per job. Reads for the same
 * account at the same time share one query; nothing is kept afterwards, so a new plan shows at once.
 * `admit` is asked only when a new query would start, and its refusal is returned as it is.
 */
export function createPlannedLotsService({ bigquery, sql } = {}) {
  if (!bigquery || typeof bigquery.query !== "function") {
    throw new TypeError("A bounded BigQuery read client is required.");
  }
  const query = sql ?? readFileSync(new URL("../../sql/insights/planned_lots.sql", import.meta.url), "utf8");
  const shared = createSharedReads();
  return async function queryPlannedLots({ jobPrefix, signal, admit } = {}) {
    if (!JobPrefixSchema.safeParse(jobPrefix).success) throw new TypeError("An account job prefix is required.");
    return shared(jobPrefix, async (bounded) => Object.freeze({
      ok: true,
      rows: rowsFrom(await bigquery.query({ sql: query, parameters: { job_prefix: jobPrefix }, signal: bounded }), jobPrefix),
    }), { signal, admit });
  };
}
