// One read per key at a time, with a failure kept briefly so page loads cannot repeat it at once.

export const READ_FAILURE_CACHE_MS = 30_000;
// Longer than the BigQuery read client's own query wait.
const READ_TIMEOUT_MS = 60_000;
const FAILURE_LIMIT = 200;

function untilAborted(pending, signal) {
  if (!signal) return pending;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    pending.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}

/**
 * `load` runs under its own time limit, never a caller's signal, so one caller leaving does not
 * fail the others. A thrown error, or a result with `ok: false`, is a failure. `admit` is asked
 * only when a new read would start; whatever it returns refuses that caller and is not kept.
 */
export function createSharedReads({ now = () => Date.now(), failureMs = READ_FAILURE_CACHE_MS, timeoutMs = READ_TIMEOUT_MS } = {}) {
  const running = new Map();
  const failed = new Map();
  function start(key, load) {
    const pending = (async () => load(AbortSignal.timeout(timeoutMs)))();
    const keep = () => {
      while (failed.size >= FAILURE_LIMIT) failed.delete(failed.keys().next().value);
      failed.set(key, { at: now(), pending });
    };
    running.set(key, pending);
    pending.then((result) => { if (result?.ok === false) keep(); }, keep).finally(() => running.delete(key));
    return pending;
  }
  return async function read(key, load, { signal, admit } = {}) {
    signal?.throwIfAborted();
    const failure = failed.get(key);
    if (failure) {
      if (now() - failure.at < failureMs) return failure.pending;
      failed.delete(key);
    }
    let pending = running.get(key);
    if (!pending) {
      const refused = admit?.();
      if (refused) return refused;
      pending = start(key, load);
    }
    return untilAborted(pending, signal);
  };
}
