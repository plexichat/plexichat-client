// Audit of the remaining secret reveal toggles (ux-bot-token-reveal lane):
// the bot-token Reveal/Hide toggle in settings/applications keeps its text
// AND aria-pressed in sync with the masked/revealed state, but the auth
// password toggles (login.js, register.js, and reset-password-page.js in
// both shipped copies) flipped input type + eye icons + aria-label without
// ever writing aria-pressed. Assistive tech therefore got no machine-
// readable pressed state for "password is currently visible", and the
// shipped HTML carried no initial pressed state either. The fix writes
// aria-pressed alongside the label flip ("true" while revealed, "false"
// while masked) and ships aria-pressed="false" in the HTML.
//
// Assertions stay scalar/attribute checks: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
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

const ICONS = '<i class="ph ph-eye eye-icon"></i><i class="ph ph-eye-slash eye-off-icon hidden"></i>';

function stubApi(win) {
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return {}; },
  };
}

/** Assert one full masked -> revealed -> masked round trip on a toggle. */
function assertRoundTrip(win, input, btn, where) {
  assert.equal(input.type, 'password', `${where}: starts masked`);
  assert.equal(btn.getAttribute('aria-pressed'), 'false', `${where}: starts unpressed`);
  btn.focus();
  btn.click();
  assert.equal(input.type, 'text', `${where}: click reveals`);
  assert.equal(btn.getAttribute('aria-label'), 'Hide password', `${where}: label flips to Hide`);
  assert.equal(btn.getAttribute('aria-pressed'), 'true', `${where}: pressed while revealed`);
  assert.equal(win.document.activeElement === btn, true, `${where}: focus stays on the toggle`);
  btn.click();
  assert.equal(input.type, 'password', `${where}: second click masks again`);
  assert.equal(btn.getAttribute('aria-label'), 'Show password', `${where}: label flips back`);
  assert.equal(btn.getAttribute('aria-pressed'), 'false', `${where}: unpressed once masked`);
  assert.equal(win.document.activeElement === btn, true, `${where}: focus survives the round trip`);
}

test('login password toggle syncs aria-pressed with visibility', async () => {
  const win = new Window({ url: `${ORIGIN}/index.html` });
  win.document.body.innerHTML = `
    <div id="status-message" class="status-message hidden"></div>
    <div id="login-section">
      <form id="login-form">
        <input id="server-address" type="text" value="">
        <input id="username" value="">
        <div class="password-input-wrapper">
          <input id="password" type="password" value="CorrectHorse9!">
          <button type="button" class="toggle-password" data-target="password"
            aria-label="Show password" aria-pressed="false">${ICONS}</button>
        </div>
        <button type="submit">Sign In</button>
      </form>
    </div>
    <div id="twofa-section" class="hidden">
      <form id="twofa-form"><input id="twofa-code" type="text"><button type="submit">Verify</button></form>
      <button type="button" id="twofa-back-btn">Back</button>
    </div>`;
  stubApi(win);
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/login.js?pw-pressed=${importSeq}`);
  installGlobals(win);
  await win.PlexiLogin.initLoginPage();
  installGlobals(win);
  assertRoundTrip(win, win.document.getElementById('password'),
    win.document.querySelector('.toggle-password'), 'login');
});

test('register password toggles sync aria-pressed with visibility', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  win.document.body.innerHTML = `
    <form id="register-form">
      <input id="server-address" type="text" value="">
      <div class="password-input-wrapper">
        <input id="password" type="password" value="CorrectHorse9!">
        <button type="button" class="toggle-password" data-target="password"
          aria-label="Show password" aria-pressed="false">${ICONS}</button>
      </div>
      <div id="password-requirements"></div>
      <div id="confirm-password-group">
        <div class="password-input-wrapper">
          <input id="confirm-password" type="password" value="CorrectHorse9!">
          <button type="button" class="toggle-password" data-target="confirm-password"
            aria-label="Show password" aria-pressed="false">${ICONS}</button>
        </div>
        <span class="hint"></span>
      </div>
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden"></div>`;
  stubApi(win);
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/register.js?pw-pressed=${importSeq}`);
  installGlobals(win);
  await win.PlexiRegister.initRegisterPage();
  installGlobals(win);
  for (const targetId of ['password', 'confirm-password']) {
    assertRoundTrip(win, win.document.getElementById(targetId),
      win.document.querySelector(`.toggle-password[data-target="${targetId}"]`), `register/${targetId}`);
  }
});

for (const [label, rel] of [
  ['src copy', 'src/js/reset-password-page.js'],
  ['public copy', 'public/js/reset-password-page.js'],
]) {
  test(`reset-password toggle (${label}) syncs aria-pressed with visibility`, async () => {
    const win = new Window({ url: `${ORIGIN}/reset-password.html` });
    win.document.body.innerHTML = `
      <form id="reset-password-form">
        <input id="token" type="hidden" value="">
        <label for="password">New Password</label>
        <div class="password-input-wrapper">
          <input id="password" type="password" value="CorrectHorse9!">
          <button type="button" class="toggle-password" data-target="password"
            aria-label="Show password" aria-pressed="false">${ICONS}</button>
        </div>
        <input id="confirm-password" type="password" value="CorrectHorse9!">
        <div id="error-message" role="alert"></div>
        <button id="submit-btn" type="submit">Reset Password</button>
      </form>`;
    installGlobals(win);
    globalThis.fetch = async () => ({ json: async () => ({ error: { message: 'stop' } }) });
    importSeq += 1;
    await import(`${pathToFileURL(resolve(ROOT, rel)).href}?pw-pressed=${importSeq}`);
    installGlobals(win);
    assertRoundTrip(win, win.document.getElementById('password'),
      win.document.querySelector('.toggle-password'), `reset/${label}`);
  });
}
