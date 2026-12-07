// Usability regression: the Whiteboard settings form advertises a 3-120
// second range for "Auto-save interval" (see src/settings.html), but
// initWhiteboardSettings() synced the raw `autoSave.value` straight to cloud
// settings with `syncSetting('whiteboard_auto_save', autoSave.value)` and no
// range or type check. Out-of-range, fractional, blank or non-numeric input
// was silently persisted with no inline feedback, and a stale error (if any)
// could leak across account switches. This asserts the pure validation
// contract with scalar/boolean checks only (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';

const { validateWhiteboardAutoSave } = await import(
  '../../src/js/settings/artifacts/validate-whiteboard-auto-save.js'
);

test('invalid auto-save interval is rejected and carries an inline error message', () => {
  // 0 / 2 / 121 / 9999 / -5 / 3.5 / 'abc' / '1e2' / NaN were all synced as-is
  // by the old raw-value path, with no message shown to the user.
  for (const raw of ['0', '2', '121', '9999', '-5', '3.5', 'abc', '12abc', '1e2', NaN]) {
    const result = validateWhiteboardAutoSave(raw);
    assert.equal(result.ok, false, `expected ${JSON.stringify(raw)} to be rejected`);
    assert.equal(result.value, null, `expected no value for ${JSON.stringify(raw)}`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      `expected user-facing inline error text for ${JSON.stringify(raw)}`);
  }
});

test('blank / cleared input is rejected with an inline error', () => {
  for (const raw of ['', '   ', null, undefined]) {
    const result = validateWhiteboardAutoSave(raw);
    assert.equal(result.ok, false, `expected blank ${JSON.stringify(raw)} to be rejected`);
    assert.equal(typeof result.error === 'string' && result.error.length > 0, true,
      'expected user-facing inline error text for a cleared input');
  }
});

test('in-range whole numbers parse to integers and produce no error', () => {
  assert.equal(validateWhiteboardAutoSave('3').value, 3);
  assert.equal(validateWhiteboardAutoSave('120').value, 120);
  assert.equal(validateWhiteboardAutoSave(' 42 ').value, 42);
  assert.equal(validateWhiteboardAutoSave('3').ok, true);
  assert.equal(validateWhiteboardAutoSave('120').ok, true);
  assert.equal(validateWhiteboardAutoSave('42').error, '');
});
