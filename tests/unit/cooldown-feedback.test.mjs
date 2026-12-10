// Pure contract for the shared slowmode / rate-limit feedback helper. Scalar
// assertions only — no DOM, no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  MAX_COOLDOWN_SECONDS,
  parseRetryAfterSeconds,
  formatCountdown,
  remainingSeconds,
  cooldownMessage,
} = await import('../../src/js/cooldown-feedback.js');

test('Retry-After values parse to bounded whole seconds', () => {
  assert.equal(parseRetryAfterSeconds(5), 5);
  assert.equal(parseRetryAfterSeconds('5'), 5);
  assert.equal(parseRetryAfterSeconds(' 4.2 '), 5, 'fractional seconds round up');
  assert.equal(parseRetryAfterSeconds(0), 0);
  assert.equal(parseRetryAfterSeconds(999999), MAX_COOLDOWN_SECONDS, 'clamped to slowmode ceiling');
});

test('malformed Retry-After values are rejected so callers can fall back', () => {
  for (const raw of [null, undefined, '', 'abc', 'NaN', -1, true, {}, Infinity]) {
    assert.equal(parseRetryAfterSeconds(raw), null, `expected null for ${JSON.stringify(raw)}`);
  }
});

test('countdown labels are short and human-readable', () => {
  assert.equal(formatCountdown(0), '0s');
  assert.equal(formatCountdown(5), '5s');
  assert.equal(formatCountdown(59), '59s');
  assert.equal(formatCountdown(60), '1m');
  assert.equal(formatCountdown(90), '1m 30s');
  assert.equal(formatCountdown('abc'), '0s');
});

test('remaining time is derived from a deadline, not from tick counts', () => {
  const deadline = 10_000;
  assert.equal(remainingSeconds(deadline, 10_000), 0, 'expired exactly at the deadline');
  assert.equal(remainingSeconds(deadline, 10_001), 0, 'never negative after expiry');
  assert.equal(remainingSeconds(deadline, 9_500), 1, 'a partial second still counts as 1');
  assert.equal(remainingSeconds(deadline, 9_000), 1);
  assert.equal(remainingSeconds(deadline, 8_999), 2);
  assert.equal(remainingSeconds(deadline, 0), 10);
  assert.equal(remainingSeconds(NaN, 0), 0, 'malformed deadline is inert');
  assert.equal(remainingSeconds(deadline, NaN), 0, 'malformed clock is inert');
});

test('a 429 error always carries a clear wait time, preferring server copy', () => {
  const specific = cooldownMessage(5, 'Slowmode is enabled. Try again in 4.2s');
  assert.match(specific, /Slowmode is enabled/);
  assert.match(specific, /Try again in 4\.2s/, 'specific server copy is kept verbatim');

  const generic = cooldownMessage(45, 'You are being rate limited.');
  assert.match(generic, /rate limited/);
  assert.match(generic, /45s/, 'generic copy gets an actionable countdown');

  const fallback = cooldownMessage(30);
  assert.match(fallback, /too quickly/);
  assert.match(fallback, /30s/);
});
