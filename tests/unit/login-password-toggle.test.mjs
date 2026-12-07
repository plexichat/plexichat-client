// Usability regression: the login page ships a password visibility toggle
// (index.html's .toggle-password button with the eye/eye-off icons), but
// login.js never wired a click handler for it, so the control was dead while
// the same toggle worked on the register and reset-password pages. Activating
// it must reveal/hide the password, keep the icon and accessible name in sync,
// and leave focus on the toggle instead of dropping it to <body>.
//
// Assertions stay scalar/attribute checks on purpose: no happy-dom DOM
// deep-diff (see scripts/run-node-test.mjs for why that is dangerous here).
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
  await import(`../../src/js/login.js?password-toggle=${importSeq}`);
  return win.PlexiLogin;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <div id="status-message" class="status-message hidden"></div>
    <div id="login-section">
      <form id="login-form">
        <div class="form-group">
          <label for="server-address">Server</label>
          <input id="server-address" type="text" value="">
        </div>
        <div class="form-group">
          <label for="username">Username</label>
          <input id="username" value="">
        </div>
        <div class="form-group">
          <label for="password">Password</label>
          <div class="password-input-wrapper">
            <input id="password" type="password" value="CorrectHorse9!">
            <button type="button" class="toggle-password" data-target="password" aria-label="Show password">
              <i class="ph ph-eye eye-icon"></i>
              <i class="ph ph-eye-slash eye-off-icon hidden"></i>
            </button>
          </div>
        </div>
        <button type="submit">Sign In</button>
      </form>
    </div>
    <div id="twofa-section" class="hidden">
      <form id="twofa-form">
        <input id="twofa-code" type="text">
        <button type="submit">Verify</button>
      </form>
      <button type="button" id="twofa-back-btn">Back</button>
    </div>`;
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return {}; },
  };
}

test('the login password toggle reveals the password, syncs its label and keeps focus', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  fixture(win);
  const api = await loadLogin(win);
  installGlobals(win);
  await api.initLoginPage();

  const input = win.document.getElementById('password');
  const btn = win.document.querySelector('.toggle-password');
  const eye = btn.querySelector('.eye-icon');
  const eyeOff = btn.querySelector('.eye-off-icon');

  assert.equal(input.type, 'password', 'the password starts masked');
  assert.equal(btn.getAttribute('aria-label'), 'Show password');
  assert.equal(eyeOff.classList.contains('hidden'), true);

  // Simulate keyboard activation: focus the toggle, then press it.
  btn.focus();
  assert.equal(win.document.activeElement === btn, true, 'precondition: the toggle has focus');
  btn.click();

  assert.equal(input.type, 'text', 'activating the toggle must reveal the password');
  assert.equal(input.value, 'CorrectHorse9!', 'revealing must not drop the typed value');
  assert.equal(btn.getAttribute('aria-label'), 'Hide password',
    'the accessible name must describe the next action');
  assert.equal(eye.classList.contains('hidden'), true, 'the eye icon is hidden while revealed');
  assert.equal(eyeOff.classList.contains('hidden'), false, 'the eye-off icon is shown while revealed');
  assert.equal(win.document.activeElement === btn, true,
    'the toggle must keep focus instead of dropping it to <body>');

  btn.click();

  assert.equal(input.type, 'password', 'a second activation must mask the password again');
  assert.equal(btn.getAttribute('aria-label'), 'Show password');
  assert.equal(eye.classList.contains('hidden'), false);
  assert.equal(eyeOff.classList.contains('hidden'), true);
  assert.equal(win.document.activeElement === btn, true, 'focus must survive the round trip');
});
