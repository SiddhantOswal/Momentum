const SAFE_CODE = /^[A-Z0-9_]{1,64}$/;

/** An error's code when it is safe to report, which provider messages never are. */
export function safeReasonCode(error) {
  return typeof error?.code === "string" && SAFE_CODE.test(error.code) ? error.code : "INTEGRATION_ERROR";
}

/** Logs why a model call failed, without provider text, and returns the code to report. */
export function logModelCallFailure(event, error, fields = {}) {
  const code = safeReasonCode(error);
  const status = error?.detail?.status;
  console.error(JSON.stringify({ event, ...fields, code, ...(status === undefined ? {} : { status }) }));
  return code;
}
