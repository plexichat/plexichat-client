/**
 * A11y regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the settings avatar-upload
 * sub-form reported an oversized or non-image file only through an error toast.
 * The visually hidden #avatar-input kept no aria-invalid, no aria-describedby
 * link to a visible message, had no inline error node, and no focus ever
 * reached the field (or the visible #change-avatar-btn that proxies it).
 *
 * Both wiring paths (settings/profile/index.js and the legacy
 * modules/settings/settings-ui.js) now route the failure through the shared
 * form-field-errors helper. Focus is handed to the visible proxy button
 * because the picker itself is hidden. Toast copy is left untouched.
 *
 * Scalar source/attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const HTML = readFileSync(
  process.env.PLEXICHAT_ZA188_HTML || new URL('../../src/settings.html', import.meta.url),
  'utf8',
);
const P1 = readFileSync(
  process.env.PLEXICHAT_ZA188_P1 || new URL('../../src/js/settings/profile/index.js', import.meta.url),
  'utf8',
);
const P2 = readFileSync(
  process.env.PLEXICHAT_ZA188_P2 || new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url),
  'utf8',
);

function inlineErrorNode() {
  const line = HTML.split('\n').find((l) => l.includes('id="avatar-input-error"'));
  assert.ok(line, 'settings.html must render the inline #avatar-input-error node');
  return line;
}

test('settings markup renders a linked, assertive inline avatar error node', () => {
  const line = inlineErrorNode();
  assert.match(line, /class="error-message"/, 'it uses the shared error-message styling');
  assert.match(line, /role="alert"/, 'the error must be announced assertively');
  assert.match(line, /aria-live="assertive"/, 'an explicit assertive live region must be present');
  assert.match(HTML, /id="avatar-input"/, 'the offending file input must still exist');
  assert.match(HTML, /id="change-avatar-btn"/, 'the visible proxy button must still exist');
});

for (const [label, src] of [['settings/profile/index.js', P1], ['modules/settings/settings-ui.js', P2]]) {
  test(`${label} routes both avatar validation errors through the shared helper`, () => {
    assert.ok(
      src.includes("from '../../app/form-field-errors.js'"),
      `${label} must import the shared field-error helper`,
    );
    assert.ok(
      src.includes("clearFieldError('avatar-input', 'avatar-input-error')"),
      `${label} must clear stale invalid state on a fresh pick`,
    );
    assert.ok(
      src.includes("clearFieldError('avatar-input', 'avatar-error')"),
      `${label} must also clear the preview-modal upload-rejection state on a fresh pick: a failed upload flags the same picker against #avatar-error, and reopening the reused preview modal without clearing it leaves the picker aria-invalid/linked to the stale message (both wiring paths share the one preview modal)`,
    );
    assert.ok(
      src.includes("flagFieldError('avatar-input', 'avatar-input-error', message)"),
      `${label} must flag/link/announce the rejected file`,
    );
    assert.ok(src.includes('Avatar must be less than 5MB'), `${label} keeps the size reason`);
    assert.ok(src.includes('Please select an image file'), `${label} keeps the type reason`);
    assert.ok(
      src.includes('avatarBtn?.focus()'),
      `${label} must move focus to the visible proxy of the hidden picker`,
    );
  });
}

test('the shared helper wires aria-invalid, aria-describedby, announcement, focus and clear', async () => {
  const win = new Window({ url: 'https://plexichat.example/settings.html' });
  globalThis.window = win;
  globalThis.document = win.document;
  globalThis.Event = win.Event;
  const { flagFieldError, clearFieldError } = await import(
    '../../src/js/app/form-field-errors.js?avatar-upload-field-error'
  );
  document.body.innerHTML = `
      <button id="change-avatar-btn">Change Avatar</button>
      <input type="file" id="avatar-input" hidden>
      <div class="error-message" id="avatar-input-error" role="alert" aria-live="assertive"></div>`;

  flagFieldError('avatar-input', 'avatar-input-error', 'Avatar must be less than 5MB');

  const input = document.getElementById('avatar-input');
  const error = document.getElementById('avatar-input-error');
  assert.equal(input.getAttribute('aria-invalid'), 'true', 'the picker must be flagged invalid');
  assert.ok(
    (input.getAttribute('aria-describedby') || '').split(/\s+/).includes('avatar-input-error'),
    'aria-describedby must resolve to the visible error',
  );
  assert.equal(error.textContent, 'Avatar must be less than 5MB', 'the reason must be visible');
  assert.equal(error.getAttribute('role'), 'alert', 'the message must be announced');
  assert.ok(document.activeElement === input, 'the helper moves focus to the flagged field');

  // The proxy is the control a keyboard user actually sees after rejection.
  document.getElementById('change-avatar-btn').focus();
  assert.ok(document.activeElement === document.getElementById('change-avatar-btn'), 'focus can then be handed to the visible picker proxy');

  // A correction clears both the invalid state and the stale link/copy.
  clearFieldError('avatar-input', 'avatar-input-error');
  assert.equal(input.hasAttribute('aria-invalid'), false, 'aria-invalid must be removed');
  assert.equal((input.getAttribute('aria-describedby') || '').includes('avatar-input-error'), false,
    'a stale aria-describedby reference must not survive');
  assert.equal(error.textContent, '', 'the visible error copy must be cleared');
});
