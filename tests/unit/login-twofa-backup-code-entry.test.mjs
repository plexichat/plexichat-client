// UX regression: the login 2FA prompt advertises backup codes, which the
// server displays as XXXX-XXXX (8 hex digits plus the dash). #twofa-code used
// to carry maxlength="8", so pasting a displayed backup code silently dropped
// its last character and every attempt failed. The field must not cap the
// pasted value, and the handler must strip the separators before sending the
// 8-character code the API expects. Scalar/attribute assertions only -- no
// happy-dom DOM deep-diff (see scripts/run-node-test.mjs for why that is
// dangerous here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

async function loadLogin(win, request) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/login.js?twofa-backup=${importSeq}`);
  // login.js imports ./api, which installs the real PlexiAPI at module load.
  // Override it after the import so the request payload can be inspected.
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    request,
  };
  return win.PlexiLogin;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="twofa-form">
      <div class="form-group">
        <label for="twofa-code">Code</label>
        <input id="twofa-code" type="text" autocomplete="one-time-code">
      </div>
      <div id="twofa-error" class="error-message"></div>
      <button type="submit">Verify</button>
    </form>
    <div id="status-message" class="status-message hidden" role="status" aria-live="polite"></div>`;
}

const SRC = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8');
const input = (SRC.match(/<input\b[^>]*\bid="twofa-code"[^>]*>/i) || [''])[0];

test('the 2FA code input does not cap a pasted XXXX-XXXX backup code', () => {
  assert.ok(input, 'expected #twofa-code in src/index.html');
  const cap = input.match(/\bmaxlength\s*=\s*"(\d+)"/i);
  assert.equal(cap, null,
    'no maxlength cap: the 9-character XXXX-XXXX backup code must survive the paste');
});

test('a pasted dashed backup code is sent without the separator', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  let sent = null;
  const api = await loadLogin(win, async (method, path, body) => {
    sent = { method, path, body };
    return { error: { message: 'Invalid code' } };
  });
  installGlobals(win);

  win.document.getElementById('twofa-code').value = 'ABCD-1234';
  await api.handleTwoFaSubmit();

  assert.equal(sent?.path, '/auth/2fa');
  assert.equal(sent?.body?.code, 'ABCD1234',
    'the dash must be stripped, not truncate the last hex digit');
});

test('spaced authenticator digits are normalized before the request', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  let sent = null;
  const api = await loadLogin(win, async (method, path, body) => {
    sent = { method, path, body };
    return { error: { message: 'Invalid code' } };
  });
  installGlobals(win);

  win.document.getElementById('twofa-code').value = '123 456';
  await api.handleTwoFaSubmit();

  assert.equal(sent?.body?.code, '123456');
});
