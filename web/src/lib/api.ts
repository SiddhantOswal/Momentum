// Thin client for the Momentum backend. Every call returns either data or a plain error message.
export type Result<T> = { ok: true; data: T } | { ok: false; error: string; status?: number; code?: string };

// Opens a session before protected calls. Google sign-in replaces the demo session once
// Firebase Auth is configured; until then the server's signed session cookie is used.
let session: Promise<void> | undefined;
export function ensureSession() {
  session ??= (async () => {
    const config = await request<{ authorizationMode?: string }>("/api/auth/config", undefined, true);
    if (config.ok && config.data.authorizationMode === "HACKATHON_DEMO") {
      await fetch("/api/auth/demo-session", { method: "POST", credentials: "same-origin", cache: "no-store" });
    }
  })().catch(() => { session = undefined; });
  return session;
}

/** Drops the remembered session and opens a new one, for a request that came back 401. */
export function renewSession() {
  session = undefined;
  return ensureSession();
}

// What the server answers when the Google sign-in cookie is missing or has ended.
const SIGNED_OUT = new Set(["AUTHENTICATION_REQUIRED", "INVALID_AUTHENTICATION"]);

// Whatever a page keeps for the signed-in account is dropped here. Pages register it, so this
// module imports none of them.
const forget = new Set<() => void>();
export function onSignedOut(drop: () => void) { forget.add(drop); }

/** Goes to the sign-in page when a request was refused because nobody is signed in. */
export function leaveIfSignedOut(status: number, code: unknown) {
  if (status !== 401 || typeof code !== "string" || !SIGNED_OUT.has(code)) return;
  // The next account to sign in on this tab must not see the lot that was in progress.
  for (const drop of forget) drop();
  location.assign("/login");
}

async function request<T>(path: string, init?: RequestInit, retried = false): Promise<Result<T>> {
  try {
    const response = await fetch(path, { credentials: "same-origin", ...init, headers: { Accept: "application/json", ...init?.headers } });
    // No session yet (or it expired): open one and try once more.
    if (response.status === 401 && !retried) {
      await renewSession();
      return request<T>(path, init, true);
    }
    const body = await response.json().catch(() => undefined);
    if (!response.ok || body?.ok === false) {
      leaveIfSignedOut(response.status, body?.error?.code);
      return { ok: false, status: response.status, code: body?.error?.code, error: body?.error?.message ?? `Request failed (${response.status})` };
    }
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: "Can't reach Momentum. Check the connection and try again." };
  }
}

export const logout = () => request<{ ok: true }>("/api/auth/logout", { method: "POST", cache: "no-store" }, true);

export const getJson = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

export type Defect = "WARP" | "DELAM" | "STRENGTH" | "PRINT" | "CRACK";
export const DEFECTS: { key: Defect; label: string; short: string }[] = [
  { key: "WARP", label: "Warp", short: "Warp" },
  { key: "DELAM", label: "Delamination", short: "Delam" },
  { key: "STRENGTH", label: "Box strength", short: "Strength" },
  { key: "PRINT", label: "Print", short: "Print" },
  { key: "CRACK", label: "Crease cracking", short: "Crack" },
];

export type Conditions = {
  data: { runDate: string; shift?: string; ambientRhPct: number; ambientTempC: number; paperMoisturePct: number };
  sensorSource: string;
  provenance?: { timestamp: string; freshness: string };
};

// The plant runs a day shift from 06:00 to 18:00 and a night shift otherwise.
export const currentShift = (date = new Date()) => (date.getHours() >= 6 && date.getHours() < 18 ? "DAY" : "NIGHT");
export const conditionsPath = (shift: string = currentShift()) => `/conditions/current?shift=${shift}`;

export const formatMoney = (value: number, currency = "INR") =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
export const formatNumber = (value: number, digits = 0) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(value);
