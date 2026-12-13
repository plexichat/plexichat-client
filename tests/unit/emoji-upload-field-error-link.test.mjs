/**
 * A11y regression (WCAG 3.3.1 / 4.1.2): the server custom-emoji upload form
 * reported an oversized file only through an error toast. The hidden file input
 * kept no aria-invalid, no aria-describedby link to the visible message and no
 * focus move to the failing field. The failure now goes through the shared
 * form-field-errors helper (flag / link / announce / focus / clear), with focus
 * passed on to the visible button that proxies the hidden picker.
 *
 * Scalar source/attribute assertions only; no happy-dom DOM deep-diff. These
 * assertions fail against the unfixed source.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const src = readFileSync(
  process.env.PLEXICHAT_EMOJI_UI_JS
    || new URL('../../src/js/modules/servers/parts/server-settings-ui.js', import.meta.url),
  'utf8',
);
// The per-open stale-form reset lives in its own module and the populate
// block calls it, so the reopen assertions read both sources.
const resetSrc = readFileSync(
  new URL('../../src/js/modules/servers/parts/server-settings-form-reset.js', import.meta.url),
  'utf8',
);

function emojiChangeBody() {
  const start = src.indexOf("emojiInput?.addEventListener('change'");
  assert.ok(start >= 0, 'the emoji upload change handler must exist');
  const end = src.indexOf('// Sticker upload button', start);
  assert.ok(end > start, 'the emoji handler must end before the sticker handler');
  return src.slice(start, end);
}

test('emoji upload reuses the shared field-error helper', () => {
  assert.ok(
    src.includes("from '../../../app/form-field-errors.js'"),
    'server-settings-ui.js must import the shared field-error helper',
  );
  const body = emojiChangeBody();
  assert.ok(
    body.includes("clearFieldError('emoji-upload-input', 'emoji-upload-error')"),
    'a fresh selection must clear stale invalid state',
  );
  assert.ok(
    body.includes("flagFieldError('emoji-upload-input', 'emoji-upload-error', message)"),
    'an oversized file must flag the emoji input and link the visible error',
  );
  assert.ok(body.includes('is too large (max 256KB)'), 'the specific size reason must remain visible');
  assert.ok(
    body.includes("modal.querySelector('#upload-emoji-btn')?.focus()"),
    'focus must reach the visible control that opens the hidden picker',
  );
});

test('reopening server settings clears a stale emoji upload flag from the previous visit', () => {
  // openServerSettings runs on every open of the reused modal and already
  // clears the overview fields there; the populate segment between it and
  // the tab-visibility block must also clear the hidden emoji picker, or a
  // failed upload leaves it aria-invalid/linked to the stale #emoji-upload-error
  // when the user returns to the Emoji tab (only a fresh pick cleared it).
  const start = src.indexOf('// Populate form with current values');
  assert.ok(start >= 0, 'the per-open populate block must exist');
  const end = src.indexOf('// Hide tabs based on permissions', start);
  assert.ok(end > start, 'the populate block must end before the tab gate');
  const reopen = `${src.slice(start, end)}${resetSrc}`;
  assert.ok(
    reopen.includes('resetServerSettingsFormState()'),
    'the populate block must call the per-open form reset',
  );
  assert.ok(
    reopen.includes("clearFieldError('edit-server-name', 'server-settings-error')"),
    'the reopen clears the overview field flagged against #server-settings-error',
  );
  assert.ok(
    reopen.includes("clearFieldError('emoji-upload-input', 'emoji-upload-error')"),
    'reopening must clear the emoji picker stale invalid state left by a failed upload in the reused modal',
  );
});

test('the emoji panel renders a visible inline field-error node', () => {
  const line = src.split('\n').find((l) => l.includes('id="emoji-upload-error"'));
  assert.ok(line, 'the inline #emoji-upload-error node must exist');
  assert.match(line, /class="error-message"/, 'it uses the shared error-message styling');
  assert.match(line, /role="alert"/, 'the error must be announced assertively');
});

test('the shared helper wires aria-invalid, aria-describedby, announcement and focus', async () => {
  const win = new Window({ url: 'https://plexichat.example/settings.html' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.Event = win.Event;
  const { flagFieldError } = await import(
    '../../src/js/app/form-field-errors.js?emoji-upload-field-error'
  );
  document.body.innerHTML = `
      <button id="upload-emoji-btn">Upload Emoji</button>
      <input type="file" id="emoji-upload-input" hidden>
      <div class="error-message" id="emoji-upload-error"></div>`;

  flagFieldError('emoji-upload-input', 'emoji-upload-error', 'huge.png is too large (max 256KB)');

  const input = document.getElementById('emoji-upload-input');
  const error = document.getElementById('emoji-upload-error');
  assert.equal(input.getAttribute('aria-invalid'), 'true', 'the picker must be flagged invalid');
  assert.ok(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('emoji-upload-error'),
    'aria-describedby must resolve to the visible error',
  );
  assert.equal(error.textContent, 'huge.png is too large (max 256KB)', 'the reason must be visible');
  assert.equal(error.getAttribute('role'), 'alert', 'the message must be announced');
  assert.ok(document.activeElement === input, 'focus must move to the flagged field');

  document.getElementById('upload-emoji-btn').focus();
  assert.ok(document.activeElement === document.getElementById('upload-emoji-btn'), 'focus can then be handed to the visible picker proxy');
});
