// Usability regression: the Create/Edit Channel form advertises a 0-21600
// range for "Slowmode (seconds)" (see src/app.html), but its submit handler
// used parseInt(value || "0"): out-of-range, fractional, negative or
// non-numeric input was sent unchanged (or as NaN) with no inline feedback.
// The inline #create-channel-error element was used for the name field only.
// This asserts the validation contract with scalar/boolean checks only
// (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const { validateSlowmode } = await import(
  '../../src/js/app/slowmode-validate.js'
);

test('invalid slowmode input is rejected and carries an inline error message', () => {
  // -1 / 21601 / 'abc' / '2.5' were sent unchanged (or as NaN) by the old
  // parseInt(value || "0") path, with no message shown to the user.
  for (const raw of ['-1', '-5', '21601', '999999', '2.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validateSlowmode(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank input uses the default and in-range values parse to integers', () => {
  assert.equal(validateSlowmode('').value, 0);
  assert.equal(validateSlowmode('   ').value, 0);
  assert.equal(validateSlowmode('').ok, true);
  assert.equal(validateSlowmode('0').value, 0);
  assert.equal(validateSlowmode('21600').value, 21600);
  assert.equal(validateSlowmode(' 42 ').value, 42);
  assert.equal(validateSlowmode('21600').ok, true);
});
