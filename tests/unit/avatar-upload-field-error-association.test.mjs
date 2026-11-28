/**
 * UX-104 sweep regression (WCAG 3.3.1 / 3.3.2 / 4.1.2): the avatar preview
 * sub-form still wrote both async upload rejections (server result.error and
 * a thrown transport failure) as visible-only text into #avatar-error. The
 * picker-validation sibling in the same module already uses the shared
 * flagFieldError/clearFieldError contract, so a keyboard or screen-reader
 * user got no aria-invalid, no aria-describedby link and no focus hand-off on
 * upload failure. Both rejection paths now mirror that contract while keeping
 * the accepted visible copy and assertive live region untouched.
 *
 * Plain stubs + scalar/attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flagFieldError, clearFieldError } from '../../src/js/app/form-field-errors.js';

const SRC = readFileSync(
  new URL('../../src/js/settings/profile/index.js', import.meta.url), 'utf8');
const LEGACY = readFileSync(
  new URL('../../src/js/modules/settings/settings-ui.js', import.meta.url), 'utf8');

function stubEl(id) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    id,
    value: '',
    textContent: '',
    focused: false,
    getAttribute(name) { return attrs.has(name) ? attrs.get(name) : null; },
    setAttribute(name, value) { attrs.set(name, String(value)); },
    removeAttribute(name) { attrs.delete(name); },
    hasAttribute(name) { return attrs.has(name); },
    focus() { this.focused = true; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) || [];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
    dispatch(type) { (listeners.get(type) || []).forEach((fn) => fn()); },
  };
}

let registry = {};
globalThis.document = { getElementById(id) { return registry[id] || null; } };

test('shared helper flags, links, announces, focuses and clears on correction', () => {
  registry = {
    'avatar-input': stubEl('avatar-input'),
    'avatar-error': stubEl('avatar-error'),
    'change-avatar-btn': stubEl('change-avatar-btn'),
  };
  const field = registry['avatar-input'];
  const error = registry['avatar-error'];
  const message = 'Failed to upload avatar. Please try again. Reason: offline';

  assert.equal(flagFieldError('avatar-input', 'avatar-error', message), true);
  assert.equal(error.textContent, message, 'visible reason is preserved');
  assert.equal(error.getAttribute('role'), 'alert', 'message is announced');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
  assert.equal(field.getAttribute('aria-invalid'), 'true', 'picker flagged invalid');
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('avatar-error'), true, 'visible error linked via aria-describedby');
  assert.equal(ids.map((id) => registry[id]).filter(Boolean).includes(error), true,
    'the link resolves to the real error node');
  assert.equal(field.focused, true, 'helper moves focus to the flagged field');

  // The proxy is the control a keyboard user can actually see/activate.
  registry['change-avatar-btn'].focus();
  assert.equal(registry['change-avatar-btn'].focused, true,
    'focus can be handed to the visible picker proxy');

  field.dispatch('change');
  assert.equal(field.hasAttribute('aria-invalid'), false, 'correction clears aria-invalid');
  assert.equal((field.getAttribute('aria-describedby') || '').includes('avatar-error'), false,
    'correction clears the stale link');
  assert.equal(error.textContent, '', 'correction clears the message');
  assert.equal(clearFieldError('avatar-input', 'avatar-error'), undefined, 'clear is idempotent');
});

test('avatar upload reuses the shared field-error helper for both rejections', () => {
  assert.match(SRC,
    /import\s*\{\s*flagFieldError,\s*clearFieldError\s*\}\s*from\s*'\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'the module imports the shared helper');
  assert.match(SRC,
    /clearFieldError\('avatar-input',\s*'avatar-error'\)/,
    'stale upload-rejection state is cleared');
  assert.match(SRC,
    /error\.textContent = result\.error\.message \|\| 'Failed to upload avatar';[\s\S]*?flagFieldError\('avatar-input', 'avatar-error', error\.textContent\)/,
    'a refused upload flags/links the picker with the same visible copy');
  assert.match(SRC,
    /if \(reason\) error\.textContent \+= ` Reason: \$\{reason\}`;\s*flagFieldError\('avatar-input', 'avatar-error', error\.textContent\)/,
    'a thrown upload flags/links the picker with the appended reason');
  assert.equal((SRC.match(/flagFieldError\('avatar-input', 'avatar-error', error\.textContent\)/g) || []).length,
    2, 'exactly the two rejection paths are routed through the helper');
  assert.match(SRC,
    /document\.getElementById\('change-avatar-btn'\)\?\.focus\(\)/,
    'focus is handed to the visible proxy of the hidden picker');
  assert.match(SRC,
    /flagFieldError\('avatar-input',\s*'avatar-input-error',\s*message\)/,
    'the sibling validation surface keeps the same contract');
});

test('a fresh pick and a successful upload both clear the linked error', () => {
  const pickAt = SRC.indexOf("avatarInput?.addEventListener('change'");
  assert.notEqual(pickAt, -1, 'picker change handler present');
  const pickBody = SRC.slice(pickAt, SRC.indexOf('});', pickAt));
  assert.ok(pickBody.includes("clearFieldError('avatar-input', 'avatar-error')"),
    'a new pick clears a prior upload rejection');

  const uploadAt = SRC.indexOf('uploadBtn.onclick = async () => {');
  assert.notEqual(uploadAt, -1, 'upload handler present');
  const uploadBody = SRC.slice(uploadAt, SRC.indexOf('// A modal dialog must expose', uploadAt));
  assert.ok(uploadBody.includes("clearFieldError('avatar-input', 'avatar-error');\n            PlexiAPI.invalidateCache"),
    'a successful upload clears the prior rejection state');
  assert.ok(uploadBody.includes("clearFieldError('avatar-input', 'avatar-error');\n        error.textContent = '';"),
    'a retry starts with clean field state');

  assert.match(LEGACY,
    /import \{ showAvatarPreviewModal \} from '\.\.\/\.\.\/settings\/profile\/index\.js'/,
    'the legacy settings surface imports the shared preview implementation');
  assert.match(LEGACY, /showAvatarPreviewModal\(file\)/,
    'the legacy surface delegates to that implementation, so one fix covers both');
});
