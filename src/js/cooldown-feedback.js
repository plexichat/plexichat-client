// Shared, DOM-free helper for slowmode / rate-limit user feedback.
//
// A 429 can reach the UI from two places: api/core.js (which returns the error
// to a failed send) and ui/modal.js (the "slow down" dialog). Both used to
// show either a static "Retry after 1s" or the generic "Rate limited", even
// though the server sends a useful message ("Slowmode is enabled. Try again
// in 4.2s") and a Retry-After value. Keeping the parsing and the copy in one
// pure module makes both surfaces agree and keeps them easy to unit test
// without touching the DOM.

// The channel slowmode form advertises 0..21600 seconds (see app.html and
// app/slowmode-validate.js). Clamp a cooldown to that same ceiling so a
// hostile/malformed header cannot keep a countdown alive indefinitely.
export const MAX_COOLDOWN_SECONDS = 21600;

/**
 * Parse a Retry-After / retry_after value into a bounded whole-second count.
 * Returns null for anything that is not a finite, non-negative number so the
 * caller can fall back to another source (header vs body vs default).
 *
 * @param {number|string|null|undefined} raw
 * @returns {number|null} whole seconds, clamped to [0, MAX_COOLDOWN_SECONDS]
 */
export function parseRetryAfterSeconds(raw) {
  if (raw === null || raw === undefined || typeof raw === 'boolean') return null;
  if (typeof raw === 'string' && raw.trim() === '') return null;
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.min(MAX_COOLDOWN_SECONDS, Math.ceil(value));
}

/**
 * Format a cooldown for a short, human-readable countdown label.
 *
 * @param {number|string} seconds
 * @returns {string} e.g. "0s", "5s", "2m", "1m 30s"
 */
export function formatCountdown(seconds) {
  let value = Math.ceil(Number(seconds) || 0);
  if (!Number.isFinite(value) || value < 0) value = 0;
  if (value < 60) return `${value}s`;
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
}

/**
 * Whole seconds left until an absolute deadline.
 *
 * A countdown that subtracts 1 per interval tick drifts: browsers throttle
 * timers in background tabs and a busy main thread drops ticks, so the label
 * keeps showing time that has already elapsed (and can still say "try again
 * in Ns" after the cooldown ended). Deriving the value from the deadline on
 * every tick lets a late tick catch up instead of lying.
 *
 * @param {number} deadlineMs - epoch milliseconds when the cooldown ends
 * @param {number} [nowMs=Date.now()] - current epoch milliseconds
 * @returns {number} whole seconds, rounded up, clamped at 0
 */
export function remainingSeconds(deadlineMs, nowMs = Date.now()) {
  const deadline = Number(deadlineMs);
  const now = Number(nowMs);
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return 0;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

// Cap echoed server text: it is attacker-influenced (the response body) and
// is concatenated into a toast label. The toast itself escapes its text, but
// an unbounded string is still a memory/visual nuisance.
const MAX_SERVER_MESSAGE_CHARS = 160;

/**
 * Build a clear, actionable error message for a 429.
 *
 * Prefer a specific server message when it already tells the user when to
 * retry ("Try again in 4.2s"); otherwise append the countdown to it. Fall
 * back to a generic explanation that always includes the wait time.
 *
 * @param {number|string} seconds - wait time in seconds
 * @param {string} [serverMessage] - message from the 429 response body
 * @returns {string}
 */
export function cooldownMessage(seconds, serverMessage = '') {
  const wait = formatCountdown(seconds);
  const message = typeof serverMessage === 'string'
    ? serverMessage.trim().slice(0, MAX_SERVER_MESSAGE_CHARS)
    : '';
  if (message && /try again|retry in|wait\b/i.test(message)) return message;
  if (message) return `${message} Try again in ${wait}.`;
  return `You're sending messages too quickly. Try again in ${wait}.`;
}
