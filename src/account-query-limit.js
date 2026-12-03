import defaults from "../config/account-limits.json" with { type: "json" };

const HOUR_MS = 60 * 60 * 1000;
const WINDOWS = [["perHour", HOUR_MS], ["perDay", 24 * HOUR_MS]];
const MAX_TRACKED_ACCOUNTS = 10_000;

// Analysis routes and Arc tools that run a BigQuery query for the caller. Not listed: planning (daily
// lot-plan counter), the impact summary (cached) and reads of a stored job record.
// /insights/attribution and /insights/run-dates take from the same limit themselves, only when they
// start a new read.
export const QUERY_ROUTES = new Set([
  "/conditions/current", "/risk/predict", "/risk/optimize", "/risk/similar-runs", "/risk/explanation",
  "/evidence/seen-before",
]);
export const QUERY_TOOLS = new Set(["query_metric", "search_defect_history"]);

function waitWords(seconds) {
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 120) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  return `${Math.ceil(minutes / 60)} hours`;
}

/**
 * Counts database-backed requests per account in this instance's memory. `take` records one
 * request and returns nothing, or returns the refusal with the seconds until the next is allowed.
 */
export function createAccountQueryLimit({
  limits = defaults.databaseQueries, now = Date.now, maxAccounts = MAX_TRACKED_ACCOUNTS, isExempt = () => false,
} = {}) {
  for (const [name] of WINDOWS) {
    if (!Number.isInteger(limits[name]) || limits[name] < 1) throw new RangeError(`${name} must be a positive integer.`);
  }
  const accounts = new Map();
  return Object.freeze({
    /** `principal` is a verified account; presenter accounts are not counted. */
    take(principal) {
      if (isExempt(principal)) return undefined;
      const accountId = principal.sessionId;
      const at = now();
      const recent = (accounts.get(accountId) ?? []).filter((time) => at - time < 24 * HOUR_MS);
      // The wait is the longest of the full windows, so a retry after it is not refused again.
      const waits = WINDOWS.map(([name, length]) => {
        const inWindow = recent.filter((time) => at - time < length);
        return inWindow.length < limits[name] ? 0 : inWindow[inWindow.length - limits[name]] + length - at;
      });
      const wait = Math.max(...waits);
      if (wait > 0) {
        const retryAfterSeconds = Math.max(1, Math.ceil(wait / 1000));
        accounts.set(accountId, recent);
        return {
          ok: false, status: 429,
          error: {
            code: "ACCOUNT_QUERY_LIMIT",
            message: `This account has reached its limit of data requests. Try again in ${waitWords(retryAfterSeconds)}.`,
            retryAfterSeconds,
          },
        };
      }
      // The map keeps the most recently active accounts; the oldest is dropped when it is full.
      accounts.delete(accountId);
      if (accounts.size >= maxAccounts) accounts.delete(accounts.keys().next().value);
      accounts.set(accountId, [...recent, at]);
      return undefined;
    },
  });
}
