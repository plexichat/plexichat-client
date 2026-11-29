/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.3): the server-settings
 * "Request a Bot" form reported a missing Application selection only in its
 * polite result region. The offending select was never flagged aria-invalid,
 * had no aria-describedby link to a visible reason and kept focus on the
 * button. The invalid path now routes through the shared form-field-errors
 * helper (flag / link / announce / focus / clear) while keeping the original
 * result copy and the polite async-status region. Scalar source and attribute
 * assertions only — no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const extrasSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-extras.js', import.meta.url),
  'utf8',
);
const uiSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

test('the bot-request validation reuses the shared field-error helper', () => {
  assert.ok(
    extrasSrc.includes("from '../../../app/form-field-errors.js'"),
    'server-extras.js must import the shared field-error helper',
  );
  assert.ok(
    uiSrc.includes('id="bot-request-app-error"'),
    'the visible reason needs a stable id next to the Application field',
  );
  const flagCall = extrasSrc.match(/flagFieldError\([^;]*bot-request-app-select[^;]*\);/);
  assert.ok(
    flagCall
      && /bot-request-app-error/.test(flagCall[0])
      && /Please select an application\./.test(flagCall[0]),
    'the invalid request must flag + link the select to its visible reason',
  );
  assert.ok(
    extrasSrc.includes("clearFieldError('bot-request-app-select', 'bot-request-app-error');"),
    'a valid submit must clear stale invalid state',
  );
  assert.ok(
    extrasSrc.includes("resultDiv.textContent = 'Please select an application.';"),
    'the existing visible status copy is retained',
  );
  assert.ok(
    uiSrc.includes('id="bot-request-result" class="settings-hint" role="status" aria-live="polite"'),
    'the polite async status region is retained',
  );
});

test('the shared helper flags, links, announces, focuses and clears the Application field', async () => {
  const win = new Window({ url: 'https://plexichat.example/' });
  globalThis.window = win;
  globalThis.document = win.document;
  document.body.innerHTML = `
    <select id="bot-request-app-select">
      <option value="">Select an application...</option>
      <option value="app-1">App One</option>
    </select>
    <small id="bot-request-app-error" class="field-error"></small>`;

  const { flagFieldError, clearFieldError } = await import(
    '../../src/js/app/form-field-errors.js?bot-request-field-error'
  );
  const select = document.getElementById('bot-request-app-select');
  const error = document.getElementById('bot-request-app-error');

  flagFieldError(select.id, error.id, 'Please select an application.');
  assert.equal(select.getAttribute('aria-invalid'), 'true', 'the select is flagged invalid');
  assert.ok(
    (select.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    'aria-describedby resolves to the visible reason',
  );
  assert.equal(error.textContent, 'Please select an application.', 'the reason is visible');
  assert.equal(error.getAttribute('role'), 'alert', 'the reason is announced as an error');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive live policy');
  assert.ok(document.activeElement === select, 'focus lands on the offending select');

  select.value = 'app-1';
  select.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(error.textContent, '', 'choosing an application clears the visible reason');
  assert.equal(select.hasAttribute('aria-invalid'), false, 'choosing clears aria-invalid');
  assert.ok(
    !(select.getAttribute('aria-describedby') || '').split(/\s+/).includes(error.id),
    'choosing removes the aria-describedby link',
  );

  clearFieldError(select.id, error.id);
  assert.equal(select.hasAttribute('aria-invalid'), false, 'clear is idempotent');
});
