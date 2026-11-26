// Accessibility regression: #plexiscribe-auto-save-error was a plain
// aria-live="polite" node, so an invalid auto-save interval was never announced
// as an assertive alert and the offending number input was neither flagged nor
// linked, unlike the shared field-error path used by the settings edit modal
// (b87af379). Route the message through that shared helper so it becomes
// role=alert + aria-live=assertive and clears on correction.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example/settings.html' });
for (const key of ['window', 'document', 'localStorage', 'sessionStorage',
  'navigator', 'location', 'HTMLElement', 'Event']) {
  Object.defineProperty(globalThis, key, {
    value: key === 'window' ? window : window[key], writable: true, configurable: true,
  });
}

const { initPlexiscribeSettings } = await import(
  '../../src/js/settings/artifacts/plexiscribe.js'
);

async function setup() {
  window.document.body.innerHTML = `
    <div class="setting-field">
      <label for="plexiscribe-auto-save">Auto-save interval (seconds)</label>
      <input type="number" id="plexiscribe-auto-save" value="30" min="5" max="300">
      <div id="plexiscribe-auto-save-error" class="error-message" aria-live="polite"></div>
    </div>`;
  await initPlexiscribeSettings();
}

function change(value) {
  const input = window.document.getElementById('plexiscribe-auto-save');
  input.value = value;
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  return input;
}

test('invalid auto-save interval is announced as an assertive alert', async () => {
  await setup();
  const input = change('4');
  const error = window.document.getElementById('plexiscribe-auto-save-error');

  assert.equal(error.getAttribute('role'), 'alert',
    'the validation error must announce itself as an alert');
  assert.equal(error.getAttribute('aria-live'), 'assertive',
    'role=alert must not be downgraded to a polite status message');
  assert.match(error.textContent, /whole number.*5 and 300/i,
    'the visible message must still be shown');
  assert.equal(input.getAttribute('aria-invalid') === 'true', true,
    'the offending control stays flagged');
  assert.equal(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('plexiscribe-auto-save-error'),
    true,
    'the control must reference the alert');
  assert.equal(window.document.activeElement === input, true,
    'focus must move to the invalid control');
});

test('correcting the interval clears the alert and invalid state', async () => {
  await setup();
  const input = change('999');
  const error = window.document.getElementById('plexiscribe-auto-save-error');
  assert.equal(error.getAttribute('role'), 'alert');
  assert.match(error.textContent, /auto-save/i);

  change('30');

  assert.equal(error.textContent, '', 'stale copy must be cleared on correction');
  assert.equal(input.hasAttribute('aria-invalid'), false,
    'aria-invalid must be removed on correction');
  assert.equal(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('plexiscribe-auto-save-error'),
    false,
    'the stale alert link must be removed on correction');
});
