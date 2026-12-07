// Usability regression: the AutoMod rule editor's "Priority" input was read
// into the rule payload with `parseInt(value) || 0`, so fractional values were
// silently truncated, negative / absurdly large values were sent unchanged,
// and non-numeric input was coerced to the default 0 with no inline feedback.
// Unlike the other numeric inputs in that form, Priority had no validator at
// all. This asserts the pure validation contract with scalar/boolean checks
// only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const {
  validateAutomodPriority,
  AUTOMOD_PRIORITY_DEFAULT,
} = await import(
  '../../src/js/modules/servers/parts/validate-automod-priority.js'
);

test('invalid priority is rejected and carries an inline error message', () => {
  // Negative, above the 0-100 ceiling, fractional and non-numeric values were
  // either sent to the API unchanged or silently coerced to 0 by the old
  // `parseInt(value) || 0` path, with no message shown to the user.
  for (const raw of ['-1', '-5', '101', '1000', '2.5', '0.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validateAutomodPriority(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(result.value, null, `expected no value for ${JSON.stringify(raw)}`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank input uses the default and in-range values parse to integers', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const result = validateAutomodPriority(raw);
    assert.equal(result.ok, true, `expected blank ${JSON.stringify(raw)} to use the default`);
    assert.equal(result.value, AUTOMOD_PRIORITY_DEFAULT);
    assert.equal(result.error, '');
  }
  assert.equal(validateAutomodPriority('0').value, 0);
  assert.equal(validateAutomodPriority('100').value, 100);
  assert.equal(validateAutomodPriority(' 42 ').value, 42);
  assert.equal(validateAutomodPriority('0').ok, true);
  assert.equal(validateAutomodPriority('100').error, '');
});
