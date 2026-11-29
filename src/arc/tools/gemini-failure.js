const FROM_GEMINI = /^(VERTEX_|GEMINI_(SAFETY|RESPONSE)_BLOCKED$)/;

/**
 * Arc words a failed step from its error code. A command that could not get a usable answer
 * from Gemini reports SERVICE_UNAVAILABLE, which Arc would read as a records failure, so the
 * Gemini reason code takes its place.
 */
export function namingGeminiFailure(result) {
  const reason = result?.ok === false ? result.error?.reasonCode : undefined;
  return reason && FROM_GEMINI.test(reason) ? { ...result, error: { ...result.error, code: reason } } : result;
}
