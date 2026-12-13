// Usability regression: the register form's async submit disables the button
// while the request is in flight, but a submit event can still arrive from
// Enter in a field (the forgot-password page already documents and guards this
// exact case). Without a re-entry fence the handler ran twice, sending two
// registration POSTs: the second one could answer "username taken" and paint
// an error banner over a registration that was actually succeeding. Assertions
// stay scalar/boolean; no happy-dom DOM deep-diff.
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
  await import(`../../src/js/register.js?reentry=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <div class="form-group">
        <label for="server-address">Server Address</label>
        <input id="server-address" type="text" value="https://api.example.com">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="alice">
      </div>
      <div class="form-group">
        <label for="email">Email</label>
        <input id="email" value="alice@example.com">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="CorrectHorse9!">
      </div>
      <div class="form-group" id="confirm-password-group">
        <label for="confirm-password">Confirm Password</label>
        <input id="confirm-password" type="password" value="CorrectHorse9!">
        <span class="hint">Re-enter the password to confirm</span>
      </div>
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden"></div>`;
}

function tick() {
  return new Promise((resolve) => { setImmediate(resolve); });
}

test('register ignores a re-entrant submit while the first request is pending', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  installGlobals(win);

  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let calls = 0;
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    request() { calls += 1; return gate; },
  };

  const first = api.handleRegisterSubmit();
  await tick();
  assert.equal(calls, 1, 'the first submit starts one request');
  assert.equal(
    win.document.querySelector('#register-form [type="submit"]').disabled,
    true,
    'the submit button is disabled while the request is pending',
  );

  // Enter in a field can dispatch another submit even while the button is
  // disabled, so the disabled flag alone must not be the only fence.
  const second = api.handleRegisterSubmit();
  await tick();
  assert.equal(calls, 1, 'a re-entrant submit must not start a second request');

  release({ error: { message: 'registration failed' } });
  await Promise.all([first, second]);
});
