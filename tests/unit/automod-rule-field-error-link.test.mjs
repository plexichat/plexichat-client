/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the AutoMod rule editor reported a
 * missing rule name only through an error toast, and its Priority / Timeout
 * validation reasons were written as bare inline text. In both cases the
 * offending control kept no aria-invalid, no aria-describedby link to the
 * visible message and no focus move. All three now go through the shared
 * form-field-errors helper (flag / link / announce / focus / clear-on-correction),
 * with the toast copy untouched. Scalar source/attribute assertions only —
 * no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const automodSrc = readFileSync(
  process.env.PLEXICHAT_AUTOMOD_JS
    || new URL('../../src/js/modules/servers/parts/server-automod.js', import.meta.url),
  'utf8',
);
const settingsUiSrc = readFileSync(
  process.env.PLEXICHAT_SETTINGS_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);

function saveRuleBody() {
  const start = automodSrc.indexOf('async function saveAutomodRule(serverId)');
  assert.ok(start >= 0, 'saveAutomodRule must exist');
  const end = automodSrc.indexOf('const data = {', start);
  assert.ok(end > start, 'the rule payload must follow the validation block');
  return automodSrc.slice(start, end);
}

test('AutoMod rule validation reuses the shared field-error helper', () => {
  assert.ok(
    automodSrc.includes("from '../../../app/form-field-errors.js'"),
    'server-automod.js must import the shared field-error helper',
  );
  const body = saveRuleBody();
  for (const [field, error] of [
    ['automod-rule-name', 'automod-rule-name-error'],
    ['automod-rule-priority', 'automod-priority-error'],
    ['automod-timeout-duration', 'automod-timeout-error'],
  ]) {
    assert.ok(
      body.includes(`clearFieldError('${field}', '${error}')`),
      `${field}: a fresh save must clear stale invalid state`,
    );
    assert.ok(
      new RegExp(`flagFieldError\\(\\s*'${field}'`).test(body),
      `${field}: a validation failure must flag and link the offending control`,
    );
  }
  assert.ok(
    body.includes("flagFieldError('automod-rule-name', 'automod-rule-name-error', message)"),
    'a missing rule name must be linked to its inline error, not just toasted',
  );
  assert.ok(body.includes("window.showToast(message, 'error')"), 'the toast copy must be kept');
  assert.ok(body.includes('Rule name is required'), 'the specific reason must stay visible');
  assert.ok(
    !/\btimeoutError\.textContent\s*=/.test(body)
      && !/\bpriorityError\.textContent\s*=/.test(body),
    'inline reasons must no longer be written as bare, unlinked text',
  );
});

test('the AutoMod editor renders inline field-error nodes for every flagged field', () => {
  for (const id of [
    'automod-rule-name-error',
    'automod-priority-error',
    'automod-timeout-error',
  ]) {
    const line = settingsUiSrc.split('\n').find((l) => l.includes(`id="${id}"`));
    assert.ok(line, `the inline #${id} node must exist`);
    assert.match(line, /class="error-message"/, `${id} uses the shared error styling`);
    assert.match(line, /aria-live="polite"/, `${id} is an announced live region`);
  }
});

test('the shared helper wires aria-invalid, aria-describedby, announcement and focus', () => {
  const win = new Window({ url: 'https://plexichat.example/settings.html' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.Event = win.Event;
  document.body.innerHTML = `
      <input type="text" id="automod-rule-name">
      <div class="error-message" id="automod-rule-name-error"></div>`;

  return import('../../src/js/app/form-field-errors.js?automod-rule-field-error')
    .then(({ flagFieldError, clearFieldError }) => {
      flagFieldError('automod-rule-name', 'automod-rule-name-error', 'Rule name is required');

      const input = document.getElementById('automod-rule-name');
      const error = document.getElementById('automod-rule-name-error');
      assert.equal(input.getAttribute('aria-invalid'), 'true', 'the field must be flagged invalid');
      assert.ok(
        (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('automod-rule-name-error'),
        'aria-describedby must resolve to the visible inline error',
      );
      assert.equal(error.textContent, 'Rule name is required', 'the reason must be visible');
      assert.equal(error.getAttribute('role'), 'alert', 'the message must be announced');
      assert.ok(document.activeElement === input, 'focus must move to the flagged field');

      input.value = 'Slur Filter';
      input.dispatchEvent(new win.Event('input', { bubbles: true }));
      assert.equal(error.textContent, '', 'correction clears the visible reason');
      assert.equal(input.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
      assert.ok(
        !(input.getAttribute('aria-describedby') || '').split(/\s+/).includes('automod-rule-name-error'),
        'correction removes the aria-describedby link',
      );

      // clearFieldError (used by editor reset) is safe when nothing was flagged.
      clearFieldError('automod-rule-name', 'automod-rule-name-error');
      assert.equal(input.hasAttribute('aria-invalid'), false);
    });
});
