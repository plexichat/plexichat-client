// Usability regression: the Server Settings overview form advertises a 1-100
// range for "Max Reactions per Message", but its submit handler used
// `parseInt(value) || 20`. Out-of-range, negative, fractional or non-numeric
// input was silently coerced to the default (or sent unchanged), and the only
// inline error element (#server-settings-error) was used for the name field,
// so the user got no feedback at all. This asserts the validation contract
// with scalar/boolean checks only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

// One imported dependency registers a document-level listener at module scope.
globalThis.document = { addEventListener() {}, getElementById() { return null; } };
globalThis.window = globalThis;

const { validateMaxReactions } = await import(
  '../../src/js/modules/servers/parts/server-settings-ui.js?max-reactions-validation'
);

test('invalid max-reactions input is rejected and carries an inline error message', () => {
  // 0 / 101 / 'abc' / '2.5' were silently coerced to 20, 101, 20 and 2 by the
  // old `parseInt(value) || 20` path, with no message shown to the user.
  for (const raw of ['0', '-5', '101', '1000', '2.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validateMaxReactions(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank input uses the default and in-range values parse to integers', () => {
  assert.equal(validateMaxReactions('').value, 20);
  assert.equal(validateMaxReactions('   ').value, 20);
  assert.equal(validateMaxReactions('').ok, true);
  assert.equal(validateMaxReactions('1').value, 1);
  assert.equal(validateMaxReactions('100').value, 100);
  assert.equal(validateMaxReactions(' 42 ').value, 42);
  assert.equal(validateMaxReactions('100').ok, true);
});
