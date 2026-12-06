// WCAG 3.3.1 - error identification on the login 2FA challenge.
//
// A server rejection of the submitted code only updated the form-level
// #status-message and left focus on the Verify button: #twofa-code was never
// flagged invalid, tied to an inline error, or given focus, so a keyboard or
// screen-reader user could not tell which control to correct. The client-side
// empty-code path already uses showFieldError(); a rejected code must behave
// the same way. Scalar/attribute assertions only -- no happy-dom DOM deep-diff
// (see scripts/run-node-test.mjs for why that is dangerous here).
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

async function loadLogin(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/login.js?twofa-reject=${importSeq}`);
  // login.js imports ./api, which installs the real PlexiAPI at module load.
  // Override it *after* the import so the rejection branch, not the network
  // catch branch, is exercised.
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return { error: { message: 'Invalid or expired 2FA code' } }; },
  };
  return win.PlexiLogin;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="twofa-form">
      <div class="form-group">
        <label for="twofa-code">Code</label>
        <input id="twofa-code" type="text" value="000000" maxlength="8" autocomplete="one-time-code">
      </div>
      <div id="twofa-error" class="error-message"></div>
      <button type="submit">Verify</button>
    </form>
    <div id="status-message" class="status-message hidden" role="status" aria-live="polite"></div>`;
}

test('a rejected 2FA code flags, links and focuses the code field', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  const api = await loadLogin(win);
  installGlobals(win);

  const code = win.document.getElementById('twofa-code');
  win.document.querySelector('#twofa-form [type="submit"]')?.focus();

  await api.handleTwoFaSubmit();

  assert.equal(code.getAttribute('aria-invalid'), 'true',
    'the rejected code field must be flagged invalid');
  const ids = (code.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  assert.equal(ids.includes('twofa-code-error'), true,
    'the code field must reference its inline error');
  const error = win.document.getElementById('twofa-code-error');
  assert.ok(error, 'an inline error must be shown for the rejected code');
  assert.equal(error.getAttribute('role'), 'alert', 'the inline error must be announced');
  assert.match(error.textContent, /code/i, 'the inline error must say what to fix');
  assert.equal(win.document.activeElement === code, true,
    'focus must move from the Verify button to the invalid code field');
  assert.match(win.document.getElementById('status-message').textContent, /2fa/i,
    'the form-level banner must still explain the failure');
});
