const BLOCK_CODES = new Set(["GEMINI_SAFETY_BLOCKED", "GEMINI_RESPONSE_BLOCKED"]);

/** A blocked photo gets its own words (05 section 5): trying the same photo again would be blocked again. */
export function photoBlocked(reasonCode) {
  return BLOCK_CODES.has(reasonCode)
    ? { ok: false, error: { code: "SERVICE_UNAVAILABLE", reasonCode, message: "Gemini blocked this photo, so it was not checked. Try another photo." } }
    : undefined;
}
