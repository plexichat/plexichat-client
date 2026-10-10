/**
 * @fileoverview Bounded retry for idempotent UI mutations.
 *
 * The shared request() pipeline retries GETs and rate limits on its own, but a
 * mutation that fails transiently (a dropped connection, a 503) is handed
 * straight back to the caller. For an idempotent action — toggling a reaction
 * (PUT/DELETE) or unregistering a push token — one quiet retry turns a
 * momentary blip into a success instead of a rollback and an error toast.
 *
 * Only idempotent operations may be wrapped: a retried non-idempotent create
 * can duplicate.
 *
 * @module api/retry
 */

const DEFAULT_ATTEMPTS = 2;
const DEFAULT_DELAY_MS = 400;

/**
 * Whether a resolved failure is worth one more attempt.
 *
 * Client errors other than a timeout will not change on a retry, and a 429 is
 * already retried (with the server's Retry-After honoured) inside request().
 *
 * @param {ApiResponse} result
 * @returns {boolean}
 */
function isRetryableError(result) {
  const code = result?.error?.code;
  if (typeof code !== "number") return false;
  if (code === 0) return true; // transport failure / aborted timeout
  if (code === 408) return true;
  return code >= 500 && code < 600;
}

/**
 * Run an operation, retrying it once when it resolves a retryable failure.
 *
 * The operation may also throw; a throw is normalised to the standard {error}
 * shape so callers keep a single failure path.
 *
 * @template T
 * @param {() => Promise<T>} operation - The idempotent operation to run
 * @param {{attempts?: number, delayMs?: number}} [options]
 * @returns {Promise<T>} The last result, retryable or not
 */
async function retryWhenTransient(operation, {
  attempts = DEFAULT_ATTEMPTS,
  delayMs = DEFAULT_DELAY_MS,
} = {}) {
  let result;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      result = await operation();
    } catch (error) {
      result = { error: { code: 0, message: error?.message || String(error) } };
    }
    const isLast = attempt >= attempts - 1;
    if (isLast || !isRetryableError(result)) return result;
    await new Promise((resolve) => {
      setTimeout(resolve, delayMs);
    });
  }
  return result;
}

export { isRetryableError, retryWhenTransient };
