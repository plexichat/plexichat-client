// Usability regression: the Plexiscribe settings form advertises a 5-300
// second range for "Auto-save interval" (see src/settings.html), but
// initPlexiscribeSettings() synced the raw input value with
// `syncSetting('plexiscribe_auto_save', autoSave.value)` and no range or type
// check. Out-of-range, fractional, blank or non-numeric input was silently
// persisted to cloud settings with no inline feedback, and a stale error (if
// any) could leak across account switches. This asserts the pure validation
// contract with scalar/boolean checks only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const { validatePlexiscribeAutoSave } = await import(
  '../../src/js/settings/artifacts/validate-auto-save.js'
);

test('invalid auto-save interval is rejected and carries an inline error message', () => {
  // 0 / 4 / 301 / 9999 / -5 / 2.5 / 'abc' / '1e2' / NaN were all synced as-is
  // by the old raw-value path, with no message shown to the user.
  for (const raw of ['0', '4', '301', '9999', '-5', '2.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validatePlexiscribeAutoSave(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(result.value, null, `expected no value for ${JSON.stringify(raw)}`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank / cleared input is rejected with an inline error', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const result = validatePlexiscribeAutoSave(raw);
    assert.equal(result.ok, false, `expected blank ${JSON.stringify(raw)} to be rejected`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      'expected user-facing inline error text for a cleared input');
  }
});

test('in-range whole numbers parse to integers and produce no error', () => {
  assert.equal(validatePlexiscribeAutoSave('5').value, 5);
  assert.equal(validatePlexiscribeAutoSave('300').value, 300);
  assert.equal(validatePlexiscribeAutoSave(' 42 ').value, 42);
  assert.equal(validatePlexiscribeAutoSave('5').ok, true);
  assert.equal(validatePlexiscribeAutoSave('300').ok, true);
  assert.equal(validatePlexiscribeAutoSave('42').error, '');
});
