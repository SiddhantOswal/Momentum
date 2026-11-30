import { readFileSync } from "node:fs";
import { DefectSchema } from "../schemas.js";
import { createSharedReads } from "../shared-read.js";
import { BigQueryReadError } from "./bigquery-read-client.js";

export const HISTORY_MONTHS = Object.freeze(
  ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"],
);
export const HISTORY_CACHE_MS = 10 * 60 * 1000;
const COLUMNS = Object.freeze(["month", "primary_defect", "lots", "boxes"]);

const invalid = (message) => new BigQueryReadError("HISTORY_ROW_INVALID", message);

function positiveCount(value) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) throw invalid("The history query returned an invalid count.");
  return parsed;
}

/** Every month of the range, with each share worked out from the counts. A month with no rows has no share. */
function monthsFrom(result) {
  const fields = result?.schema?.fields;
  if (!Array.isArray(fields) || fields.length !== COLUMNS.length ||
      fields.some((field, index) => field.name !== COLUMNS[index])) {
    throw new BigQueryReadError("HISTORY_SCHEMA_MISMATCH", "The history query returned an unexpected result schema.");
  }
  const counted = new Map();
  for (const row of result.rows ?? []) {
    if (!Array.isArray(row.f) || row.f.length !== COLUMNS.length) throw invalid("The history query returned an invalid row.");
    const [month, primaryDefect, lots, boxes] = row.f.map((cell) => cell?.v);
    const defect = DefectSchema.safeParse(primaryDefect);
    const key = `${month} ${primaryDefect}`;
    if (!HISTORY_MONTHS.includes(month) || !defect.success || counted.has(key)) {
      throw invalid("The history query returned an unexpected month or defect.");
    }
    counted.set(key, { lots: positiveCount(lots), boxes: positiveCount(boxes) });
  }
  return HISTORY_MONTHS.map((month) => {
    const groups = DefectSchema.options.map((defect) => [defect, counted.get(`${month} ${defect}`)]);
    const total = (field) => groups.reduce((sum, [, group]) => sum + (group?.[field] ?? 0), 0);
    const lots = total("lots");
    return {
      month,
      lots,
      boxes: total("boxes"),
      mainDefect: Object.fromEntries(groups.map(([defect, group]) => [defect, {
        lots: group?.lots ?? 0,
        sharePct: lots === 0 ? null : ((group?.lots ?? 0) / lots) * 100,
      }])),
    };
  });
}

/** Monthly modeled history, shared by every account and kept for a short time. */
export function createInsightsHistoryService({ bigquery, sql, now = Date.now, cacheMs = HISTORY_CACHE_MS } = {}) {
  if (!bigquery || typeof bigquery.query !== "function") {
    throw new TypeError("A bounded BigQuery read client is required.");
  }
  const query = sql ?? readFileSync(new URL("../../sql/insights/monthly_history.sql", import.meta.url), "utf8");
  const shared = createSharedReads({ now });
  let cached;
  return async function queryMonthlyHistory({ signal } = {}) {
    if (cached && now() - cached.at < cacheMs) return cached.result;
    return shared("history", async (bounded) => {
      const result = Object.freeze({ ok: true, months: monthsFrom(await bigquery.query({ sql: query, signal: bounded })) });
      cached = { at: now(), result };
      return result;
    }, { signal });
  };
}
