// Usability regression: the AutoMod "Timeout User" action exposes a
// "Duration (seconds)" numeric input advertising min="60" (see
// src/js/modules/servers/parts/server-settings-ui.js), but saveAutomodRule()
// used `parseInt(value) || 300`: out-of-range (e.g. 10, 30, 59), negative,
// fractional and non-numeric input was silently sent to the API (or coerced to
// the 300s default) with no inline feedback. This asserts the pure validation
// contract with scalar/boolean checks only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  validateAutomodTimeout,
  AUTOMOD_TIMEOUT_DEFAULT,
} = await import(
  '../../src/js/modules/servers/parts/validate-automod-timeout.js'
);

test('invalid timeout duration is rejected and carries an inline error message', () => {
  // 0 / 10 / 30 / 59 (below the advertised min="60"), negatives, fractional
  // and non-numeric values were either sent unchanged as `duration_seconds`
  // or silently coerced to 300 by the old `parseInt(value) || 300` path, with
  // no message shown to the user.
  for (const raw of ['0', '10', '30', '59', '-5', '-300', '60.5', '2.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validateAutomodTimeout(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(result.value, null, `expected no value for ${JSON.stringify(raw)}`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank input uses the default and in-range values parse to integers', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const result = validateAutomodTimeout(raw);
    assert.equal(result.ok, true, `expected blank ${JSON.stringify(raw)} to use the default`);
    assert.equal(result.value, AUTOMOD_TIMEOUT_DEFAULT);
    assert.equal(result.error, '');
  }
  assert.equal(validateAutomodTimeout('60').value, 60);
  assert.equal(validateAutomodTimeout('300').value, 300);
  assert.equal(validateAutomodTimeout(' 120 ').value, 120);
  assert.equal(validateAutomodTimeout('60').ok, true);
  assert.equal(validateAutomodTimeout('300').error, '');
});
