// UX regression: the Settings -> Applications create form reported an empty
// name only in the form-level role=alert #app-form-error node. The offending
// #app-name control was left with no aria-invalid, no aria-describedby link to
// the visible message, and never received focus, so keyboard/screen-reader
// users were not taken to the field that needed correcting. The shared
// flagFieldError/clearFieldError helper now flags, links, announces, focuses
// and clears on correction. Scalar/boolean assertions only, no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/settings.html' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};
globalThis.showToast = win.showToast;
win.copyToClipboard = () => {};

const { setupApplicationHandlers } = await import('../../src/js/settings/applications/index.js');

function openForm() {
  document.body.innerHTML = `
    <form id="app-form">
      <label for="app-name">Application Name</label>
      <input type="text" id="app-name" aria-describedby="app-name-hint">
      <p id="app-name-hint">The name of your application.</p>
      <div id="app-form-error" class="error-message" role="alert" aria-live="assertive"></div>
      <button type="submit" id="save-app-btn">Save</button>
    </form>`;
  setupApplicationHandlers();
  return {
    form: document.getElementById('app-form'),
    input: document.getElementById('app-name'),
    error: document.getElementById('app-form-error'),
  };
}

function submit(form) {
  form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
}

test('empty name flags, links, announces and focuses the offending input', () => {
  const { form, input, error } = openForm();
  input.value = '   ';

  submit(form);

  assert.match(error.textContent, /application name is required/i,
    'the visible inline message must still be shown');
  assert.equal(error.getAttribute('role'), 'alert', 'error announces itself');
  assert.equal(error.getAttribute('aria-live'), 'assertive', 'assertive, not polite');
  assert.equal(input.getAttribute('aria-invalid'), 'true',
    'the offending control must be flagged invalid');
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('app-form-error'), true,
    'the visible error must be linked via aria-describedby');
  assert.equal(ids.includes('app-name-hint'), true,
    'the pre-existing hint association must be preserved');
  assert.equal(document.activeElement === input, true,
    'focus must move to the invalid control');
});

test('correcting the name clears the message and the aria wiring', () => {
  const { form, input, error } = openForm();
  input.value = '';
  submit(form);
  assert.equal(input.getAttribute('aria-invalid'), 'true');

  input.value = 'My Bot';
  input.dispatchEvent(new win.Event('input', { bubbles: true }));

  assert.equal(error.textContent, '', 'visible error cleared on correction');
  assert.equal(input.hasAttribute('aria-invalid'), false, 'aria-invalid removed');
  const ids = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('app-form-error'), false, 'stale error link removed');
  assert.equal(ids.includes('app-name-hint'), true, 'hint link retained');
});

test('shipped markup labels the validated input and declares an assertive error node', () => {
  const html = readFileSync(new URL('../../src/settings.html', import.meta.url), 'utf8');
  const label = html.match(/<label\b[^>]*\bfor="app-name"[^>]*>/i)?.[0] || '';
  assert.ok(label, 'the visible label must target #app-name');
  const inputTag = html.match(/<input[^>]*id="app-name"[^>]*>/i)?.[0] || '';
  assert.match(inputTag, /\baria-describedby="[^"]*app-name-hint/,
    'the hint association must exist in the shipped markup');
  const errTag = html.match(/<div[^>]*id="app-form-error"[^>]*>/i)?.[0] || '';
  assert.match(errTag, /\brole="alert"/, 'the error node is announced as an alert');
});
