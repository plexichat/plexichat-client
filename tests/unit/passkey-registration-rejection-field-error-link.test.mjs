/**
 * UX-108 regression (WCAG 3.3.1 / 4.1.2): an async WebAuthn registration
 * rejection wrote its reason only into the visible #add-passkey-error node.
 * The sibling client-side empty-name path already uses the shared
 * flagFieldError/clearFieldError contract, so a rejected registration now
 * mirrors it. Plain DOM stubs + scalar/attribute assertions only; happy-dom
 * objects are never deep-diffed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';

register(new URL('./extensionless-imports.mjs', import.meta.url));

class El {
  constructor(id) {
    this.id = id;
    this.attrs = new Map();
    this.listeners = new Map();
    this.value = '';
    this.textContent = '';
    this.innerHTML = '';
    this.disabled = false;
    this.dataset = {};
  }
  getAttribute(name) { return this.attrs.has(name) ? this.attrs.get(name) : null; }
  setAttribute(name, value) { this.attrs.set(name, String(value)); }
  removeAttribute(name) { this.attrs.delete(name); }
  hasAttribute(name) { return this.attrs.has(name); }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  fire(type) { for (const fn of [...(this.listeners.get(type) || [])]) fn({ type }); }
  focus() { fakeDoc.activeElement = this; }
}

const els = new Map();
const fakeDoc = {
  activeElement: null,
  getElementById(id) {
    if (!els.has(id)) els.set(id, new El(id));
    return els.get(id);
  },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  addEventListener() {},
};

const fakeWin = {
  showToast() {},
  renderSpinner() { return '<span class="spinner"></span>'; },
  renderInlineLoading(msg) { return `<span>${msg}</span>`; },
  PublicKeyCredential: function () {},
  addEventListener() {},
  location: { href: 'https://plexichat.example/settings.html', origin: 'https://plexichat.example' },
};

globalThis.window = fakeWin;
globalThis.document = fakeDoc;
globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
globalThis.sessionStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };

const { PlexiAPI } = await import('../../src/js/api.js');
const { handleAddPasskey } = await import('../../src/js/settings/security/passkeys.js?ux108');

function mount(rejection) {
  els.clear();
  fakeDoc.activeElement = null;
  const field = fakeDoc.getElementById('passkey-device-name');
  const error = fakeDoc.getElementById('add-passkey-error');
  field.value = 'My Laptop';
  field.textContent = '';
  error.textContent = '';
  const submitBtn = new El('submit-btn');
  const form = { querySelector() { return submitBtn; } };
  const original = PlexiAPI.getPasskeyRegisterOptions;
  PlexiAPI.getPasskeyRegisterOptions = async () => { throw rejection; };
  return { field, error, submitBtn, form, original };
}
function describedBy(field) {
  return (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
}

test('a rejected async registration flags, links, announces and focuses the device name', async () => {
  const { field, error, form, original } = mount(new Error('Network down'));
  try {
    await handleAddPasskey({ preventDefault() {}, target: form });
    assert.match(error.textContent, /Network down/, 'the visible inline reason stays');
    assert.equal(field.getAttribute('aria-invalid'), 'true', 'the offending control is flagged');
    assert.equal(describedBy(field).includes('add-passkey-error'), true, 'error linked via aria-describedby');
    assert.equal(error.getAttribute('role'), 'alert', 'error is announced');
    assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
    assert.equal(fakeDoc.activeElement === field, true, 'focus moves to the failing control');

    field.value = 'Another Laptop';
    field.fire('input');
    assert.equal(field.getAttribute('aria-invalid'), null, 'aria-invalid removed on correction');
    assert.equal(error.textContent, '', 'inline error cleared on correction');
    assert.equal(describedBy(field).includes('add-passkey-error'), false, 'stale link removed');
  } finally {
    PlexiAPI.getPasskeyRegisterOptions = original;
  }
});

test('each rejection branch keeps its copy and routes it through the shared helper', async () => {
  for (const [rejection, copy] of [
    [Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }), /Registration was cancelled or timed out\./],
    [Object.assign(new Error('insecure'), { name: 'SecurityError' }), /Security error\. Ensure you are using HTTPS or localhost\./],
  ]) {
    const { field, error, form, original } = mount(rejection);
    try {
      await handleAddPasskey({ preventDefault() {}, target: form });
      assert.match(error.textContent, copy, 'branch-specific visible copy stays');
      assert.equal(field.getAttribute('aria-invalid'), 'true', 'control flagged on this branch');
      assert.equal(describedBy(field).includes('add-passkey-error'), true, 'error linked on this branch');
      assert.equal(fakeDoc.activeElement === field, true, 'focus moved on this branch');
    } finally {
      PlexiAPI.getPasskeyRegisterOptions = original;
    }
  }
});

test('the shared helper is used by both the empty-name and async-rejection paths', () => {
  const src = readFileSync(
    new URL('../../src/js/settings/security/passkeys.js', import.meta.url), 'utf8',
  );
  assert.match(src, /import \{ flagFieldError, clearFieldError \} from '\.\.\/\.\.\/app\/form-field-errors\.js'/,
    'imports the shared helper');
  const flagged = (src.match(/flagFieldError\('passkey-device-name', 'add-passkey-error'/g) || []).length;
  assert.equal(flagged >= 2, true,
    'client-side validation and async rejection both flag #passkey-device-name');

  const marker = "console.error('Passkey registration error:', err);";
  const start = src.indexOf(marker);
  assert.notEqual(start, -1, 'found the async catch block');
  const body = src.slice(start, src.indexOf('} finally {', start));
  assert.match(body, /errorDiv\.textContent = err\.message \|\| 'Failed to add passkey';/,
    'the rejection still writes visible copy');
  assert.match(body, /flagFieldError\('passkey-device-name', 'add-passkey-error', errorDiv\.textContent\)/,
    'that copy is routed through the shared contract');
});
