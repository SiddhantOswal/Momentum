// Production sign-in: Google accounts through Firebase Authentication, held in an HttpOnly
// Firebase session cookie (works for page requests and the live event stream alike).
// Every verified Google account, on any domain, has full access to its own records.
import { createHash } from "node:crypto";

export const SESSION_COOKIE = "__Host-momentum-session";
export const SESSION_DAYS = 5;
const verified = new WeakSet();

export const isSessionPrincipal = (p) => p !== null && typeof p === "object" && verified.has(p);
export const canApprove = (p) => p?.role === "manager" || p?.role === "supervisor";

export function accountOwnsJob(principal, jobId) {
  return isSessionPrincipal(principal) && typeof jobId === "string" &&
    new RegExp(`^JOB-USER-${principal.sessionId}-[a-f0-9]{40}$`).test(jobId);
}

export function accountOwnsLot(principal, lotId) {
  return isSessionPrincipal(principal) && typeof lotId === "string" &&
    new RegExp(`^LOT-USER-${principal.sessionId}-[a-f0-9]{12}$`).test(lotId);
}

export function accountJobIdentity(principal, identity) {
  if (!isSessionPrincipal(principal)) throw new TypeError("Verified Google session required.");
  const keyHash = createHash("sha256").update(JSON.stringify([principal.sessionId, identity.keyHash])).digest("hex");
  const jobNamespace = `USER-${principal.sessionId}`;
  return { ...identity, keyHash, jobNamespace, jobId: `JOB-${jobNamespace}-${keyHash.slice(0, 40)}` };
}

const fail = (status, code, message) => ({ ok: false, status, error: { code, message } });

// The Admin SDK's codes for a check that could not be made.
const PROVIDER_FAULTS = new Set(["auth/internal-error", "app/network-error", "app/network-timeout"]);
// A failed public key download arrives as an argument error, the code a bad signature also uses, so
// only its message tells them apart.
const KEY_FETCH_FAILURE = "Error fetching public keys";
const providerFault = (error) => PROVIDER_FAULTS.has(error?.code) ||
  (error?.code === "auth/argument-error" && String(error.message).includes(KEY_FETCH_FAILURE));

export function createUserSessionAuth({ auth, projectId, now = () => Date.now() } = {}) {
  const ready = !!auth && typeof auth.verifyIdToken === "function" && typeof auth.createSessionCookie === "function" &&
    typeof auth.verifySessionCookie === "function" && typeof projectId === "string";

  const principalFrom = (decoded, expiresAt) => {
    const email = typeof decoded?.email === "string" ? decoded.email.toLowerCase() : undefined;
    if (!decoded || decoded.aud !== projectId || decoded.firebase?.sign_in_provider !== "google.com" || decoded.email_verified !== true ||
        typeof decoded.uid !== "string" || !/^[A-Za-z0-9:_-]{1,128}$/.test(decoded.uid) || !email) {
      return fail(401, "INVALID_AUTHENTICATION", "Sign in again with your Google account.");
    }
    const sessionId = createHash("sha256").update(JSON.stringify([projectId, decoded.uid])).digest("hex").slice(0, 32);
    const principal = Object.freeze({ uid: decoded.uid, sessionId, expiresAt, email, name: typeof decoded.name === "string" ? decoded.name : email, role: "manager", provider: "google.com", authorizationMode: "FIREBASE_SESSION" });
    verified.add(principal);
    return { ok: true, principal };
  };

  return Object.freeze({
    configured: ready,
    /** Exchanges a fresh Google ID token for a session cookie. */
    async startSession(idToken) {
      if (!ready) return fail(503, "AUTHENTICATION_NOT_CONFIGURED", "Sign-in is not configured yet.");
      if (typeof idToken !== "string" || idToken.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) return fail(400, "VALIDATION_ERROR", "A Google sign-in token is required.");
      let decoded;
      try { decoded = await auth.verifyIdToken(idToken, true); } catch { return fail(401, "INVALID_AUTHENTICATION", "Sign in again with your Google account."); }
      // Only a recent sign-in may mint a session (Firebase's own guidance: within 5 minutes).
      if (!Number.isSafeInteger(decoded?.auth_time) || now() / 1000 - decoded.auth_time > 5 * 60) return fail(401, "RECENT_SIGN_IN_REQUIRED", "Sign in again to continue.");
      const result = principalFrom(decoded, Math.floor(now() / 1000) + SESSION_DAYS * 86400);
      if (!result.ok) return result;
      try {
        const cookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_DAYS * 24 * 60 * 60 * 1000 });
        return { ok: true, principal: result.principal, cookie, maxAge: SESSION_DAYS * 24 * 60 * 60 };
      } catch {
        return fail(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Sign-in is temporarily unavailable. Try again.");
      }
    },
    /** Verifies the session cookie on every request (revocation is checked too). */
    async authenticate(cookie) {
      if (!ready) return fail(503, "AUTHENTICATION_NOT_CONFIGURED", "Sign-in is not configured yet.");
      if (!cookie) return fail(401, "AUTHENTICATION_REQUIRED", "Sign in with your Google account to continue.");
      try {
        const decoded = await auth.verifySessionCookie(cookie, true);
        if (Number.isSafeInteger(decoded?.exp) && decoded.exp > now() / 1000) {
          return principalFrom(decoded, decoded.exp);
        }
      } catch (error) {
        // Not reaching the identity provider says nothing about the session, so nobody is signed out for it.
        if (providerFault(error)) return fail(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Sign-in could not be checked. Try again.");
        return fail(401, "INVALID_AUTHENTICATION", "Your session has ended. Sign in again.");
      }
      return fail(401, "INVALID_AUTHENTICATION", "Your session has ended. Sign in again.");
    },
  });
}

export async function initializeUserSessionAuth(env = process.env) {
  if (env.USTAAD_AUTH_MODE !== "FIREBASE_SESSION") return undefined;
  const projectId = env.PROJECT_ID ?? env.GOOGLE_CLOUD_PROJECT;
  const [{ applicationDefault, getApps, initializeApp }, { getAuth }] = await Promise.all([import("firebase-admin/app"), import("firebase-admin/auth")]);
  const name = "momentum-user-session";
  const app = getApps().find((a) => a.name === name) ?? initializeApp({ credential: applicationDefault(), projectId }, name);
  return createUserSessionAuth({ auth: getAuth(app), projectId });
}
