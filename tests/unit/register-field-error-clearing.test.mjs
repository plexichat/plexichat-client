// Usability regression: register.js flags an invalid field with an inline
// .field-error message plus aria-invalid, but used to clear both only at the
// start of the *next* submit. A user who corrected the value still saw the
// field marked invalid to sighted and screen-reader users. The flag must clear
// as soon as the field is edited (mirrors showPrompt()/confirmWithInput()).
//
// Assertions stay scalar/boolean: no happy-dom DOM deep-diff (see
// scripts/run-node-test.mjs for why that is dangerous here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
let importSeq = 0;

function installGlobals(win) {
  for (const key of ['window', 'document', 'location', 'history', 'localStorage',
    'sessionStorage', 'navigator', 'Event', 'CustomEvent', 'HTMLElement']) {
    Object.defineProperty(globalThis, key, {
      value: key === 'window' ? win : win[key], writable: true, configurable: true,
    });
  }
}

async function loadRegister(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/register.js?regclear=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <div class="form-group">
        <label for="server-address">Server Address</label>
        <input id="server-address" value="https://api.example.com">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="alice">
      </div>
      <div class="form-group">
        <label for="email">Email</label>
        <input id="email" value="not-an-email">
      </div>
    </form>
    <div id="error-message" class="hidden"></div>`;
  win.PlexiAPI = {
    token: null, init() {}, _getAccessToken() { return null; }, _setAccessToken() {},
    async request() { return {}; },
  };
}

test('correcting a flagged registration field clears inline error and aria-invalid', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  // Rebind globals: the module resolves bare `document`/`window` at call time.
  installGlobals(win);

  await api.handleRegisterSubmit();

  const email = win.document.getElementById('email');
  const group = email.closest('.form-group');

  assert.equal(email.getAttribute('aria-invalid') === 'true', true,
    'the invalid email field must be flagged');
  assert.equal(group.querySelector('.field-error') !== null, true,
    'an inline error must be shown next to the invalid field');

  email.value = 'alice@example.com';
  email.dispatchEvent(new win.Event('input', { bubbles: true }));

  assert.equal(email.hasAttribute('aria-invalid'), false,
    'correcting the value must remove aria-invalid without another submit');
  assert.equal(group.querySelector('.field-error') === null, true,
    'correcting the value must remove the inline error');
  assert.equal((email.getAttribute('aria-describedby') || '').includes('email-error'), false,
    'correcting the value must drop the stale aria-describedby error link');
});
