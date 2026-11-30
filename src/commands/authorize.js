import { demoOwnsJob, demoOwnsLot } from "../hackathon-demo-auth.js";
import { accountOwnsJob, canApprove } from "../user-session-auth.js";

const READ_METHODS = ["GET", "HEAD"];

function rejection(status, code, message) {
  return { ok: false, status, error: { code, message } };
}

function authenticatorRejection(result) {
  return { ok: false, status: result.status, error: result.error };
}

/**
 * Decides whether a request may reach a supervisor-only operation. A failure
 * carries the HTTP status the authenticators chose; a success carries the
 * verified principal, or none in local demo and adapter-free offline runs.
 */
export async function authorizeSupervisor({
  method,
  path,
  jobId,
  sessionCookie,
  demoCookie,
  authorization,
  origin,
  requestUrl,
} = {}, {
  userSessionAuth,
  hackathonAuth,
  supervisorAuthenticator,
  executionMode,
  localPrivilegedAdapterConfigured,
  traceOwners,
  traceOwnerLookup,
  isSameOrigin,
  sessionAudience,
}) {
  const crossOriginWrite = () => !READ_METHODS.includes(method) && !isSameOrigin({ origin, requestUrl });
  if (userSessionAuth) {
    const result = await userSessionAuth.authenticate(sessionCookie);
    if (!result.ok) return authenticatorRejection(result);
    if (crossOriginWrite()) return rejection(403, "ORIGIN_REQUIRED", "A same-origin request is required.");
    if (/^\/jobs\/[^/]+/.test(path) && !accountOwnsJob(result.principal, jobId)) {
      return rejection(404, "NOT_FOUND", "The job sheet was not found.");
    }
    if (path?.startsWith("/api/runs/")) {
      const runId = path.split("/")[3];
      let owner;
      try { owner = traceOwnerLookup ? await traceOwnerLookup(runId) : traceOwners.get(runId); }
      catch { return rejection(503, "SERVICE_UNAVAILABLE", "Trace ownership could not be checked."); }
      if (owner !== result.principal.sessionId) {
        return rejection(404, "NOT_FOUND", "Trace run was not found or has expired.");
      }
    }
    return { ok: true, principal: result.principal };
  }
  if (hackathonAuth.enabled) {
    const result = hackathonAuth.authenticate(demoCookie, sessionAudience?.(requestUrl));
    if (!result.ok) return authenticatorRejection(result);
    if (crossOriginWrite()) return rejection(403, "ORIGIN_REQUIRED", "A same-origin request is required.");
    if (path === "/insights/summary") return rejection(403, "DEMO_SCOPE_REQUIRED", "Use the anonymized impact summary.");
    const jobMatch = /^\/jobs\/([^/]+)/.exec(path);
    if (jobMatch && !demoOwnsJob(result.principal, jobId ?? jobMatch[1])) {
      return rejection(403, "DEMO_SCOPE_REQUIRED", "This record does not belong to this session.");
    }
    const lotMatch = /^\/lots\/([^/]+)/.exec(path);
    if (lotMatch && !demoOwnsLot(result.principal, lotMatch[1])) {
      return rejection(403, "DEMO_SCOPE_REQUIRED", "This lot does not belong to this session.");
    }
    if (path.startsWith("/api/runs/") && traceOwnerLookup) {
      let owner;
      try {
        owner = await traceOwnerLookup(path.split("/")[3]);
      } catch {
        return rejection(503, "SERVICE_UNAVAILABLE", "Trace ownership could not be checked.");
      }
      // Another session's run answers exactly like a run that does not exist.
      if (owner !== result.principal.sessionId) {
        return rejection(404, "TRACE_NOT_FOUND", "Trace run was not found or has expired.");
      }
    } else if (path.startsWith("/api/runs/") && traceOwners.get(path.split("/")[3]) !== result.principal.sessionId) {
      return rejection(403, "DEMO_SCOPE_REQUIRED", "This trace does not belong to this session.");
    }
    return { ok: true, principal: result.principal };
  }
  if (executionMode === "demo") return { ok: true };
  if (executionMode === "offline" && !localPrivilegedAdapterConfigured) return { ok: true };
  const result = await supervisorAuthenticator.authenticate(authorization);
  if (!result.ok) return authenticatorRejection(result);
  return { ok: true, principal: result.principal };
}

/** With Google sign-in, only supervisors and managers may approve a job card. */
export function authorizeApproval(principal, { userSessionAuth }) {
  if (userSessionAuth && !canApprove(principal)) {
    return rejection(403, "APPROVER_ROLE_REQUIRED", "Only a supervisor or manager can approve a job card.");
  }
  return { ok: true };
}
