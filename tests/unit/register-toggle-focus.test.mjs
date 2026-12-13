// Regression cover for the register password visibility toggles (password
// and confirm-password). login.js flips type + icons + aria-label, guards
// its target/icons, and explicitly restores focus to the toggle (some
// browsers drop focus to <body> when an input's type changes). register.js
// already guarded the target/icons and flipped the aria-label but never
// restored focus, leaving keyboard users on <body> with a dead Space/Enter
// target after activating a toggle. This is the remaining gap noted by the
// reset-password toggle audit (ux-password-toggles).
//
// The fix brings register.js to login parity: call btn.focus() after the
// flip. Assertions stay scalar/attribute checks plus explicit focus-call
// counts: no happy-dom DOM deep-diff. Note happy-dom preserves focus across
// a click on its own, so the focus assertions also count explicit
// btn.focus() calls made by the handler.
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

const ICONS = '<i class="ph ph-eye eye-icon"></i><i class="ph ph-eye-slash eye-off-icon hidden"></i>';

function fixture(win, btnInner) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <input id="server-address" type="text" value="">
      <div class="password-input-wrapper">
        <input id="password" type="password" value="CorrectHorse9!">
        <button type="button" class="toggle-password" data-target="password"
          aria-label="Show password">${btnInner}</button>
      </div>
      <div id="password-requirements"></div>
      <div id="confirm-password-group">
        <div class="password-input-wrapper">
          <input id="confirm-password" type="password" value="CorrectHorse9!">
          <button type="button" class="toggle-password" data-target="confirm-password"
            aria-label="Show password">${btnInner}</button>
        </div>
        <span class="hint"></span>
      </div>
      <button type="button" class="toggle-password" data-target="no-such-input"
        aria-label="Show password">${btnInner}</button>
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden"></div>`;
  win.PlexiAPI = {
    token: null,
    init() {},
    _getAccessToken() { return null; },
    _setAccessToken() {},
    async request() { return {}; },
  };
}

async function loadRegister(win) {
  installGlobals(win);
  importSeq += 1;
  await import(`../../src/js/register.js?register-toggle-focus=${importSeq}`);
  const api = win.PlexiRegister;
  assert.equal(typeof api?.initRegisterPage, 'function');
  installGlobals(win);
  await api.initRegisterPage();
  installGlobals(win);
  return api;
}

function countFocusCalls(win, btn) {
  let focusCalls = 0;
  const origFocus = btn.focus.bind(btn);
  btn.focus = () => { focusCalls += 1; origFocus(); };
  return () => focusCalls;
}

for (const [targetId] of [['password'], ['confirm-password']]) {
  test(`register toggle (${targetId}) keeps focus and syncs state across the flip`, async () => {
    const win = new Window({ url: `${ORIGIN}/register.html` });
    fixture(win, ICONS);
    await loadRegister(win);

    const input = win.document.getElementById(targetId);
    const btn = win.document.querySelector(`.toggle-password[data-target="${targetId}"]`);
    const eye = btn.querySelector('.eye-icon');
    const eyeOff = btn.querySelector('.eye-off-icon');
    const focusCalls = countFocusCalls(win, btn);
    const calls = () => focusCalls();

    btn.focus();
    assert.equal(win.document.activeElement === btn, true, 'precondition: toggle has focus');
    const before = calls();

    btn.click();
    assert.equal(input.type, 'text', 'click reveals the password');
    assert.equal(input.value, 'CorrectHorse9!', 'revealing keeps the typed value');
    assert.equal(btn.getAttribute('aria-label'), 'Hide password', 'label flips to Hide');
    assert.equal(eye.classList.contains('hidden'), true, 'eye hidden while revealed');
    assert.equal(eyeOff.classList.contains('hidden'), false, 'eye-off shown while revealed');
    assert.equal(calls() - before, 1, 'handler explicitly restores focus to the toggle');
    assert.equal(win.document.activeElement === btn, true, 'toggle keeps focus');

    btn.click();
    assert.equal(input.type, 'password', 'second click masks again');
    assert.equal(btn.getAttribute('aria-label'), 'Show password', 'label flips back to Show');
    assert.equal(eye.classList.contains('hidden'), false);
    assert.equal(eyeOff.classList.contains('hidden'), true);
    assert.equal(calls() - before, 2, 'focus restored again on the way back');
    assert.equal(win.document.activeElement === btn, true, 'focus survives the round trip');
  });
}

test('register toggle keeps aria-label in sync even without icons, and ignores a missing target', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win, '');
  await loadRegister(win);

  const input = win.document.getElementById('password');
  const btn = win.document.querySelector('.toggle-password[data-target="password"]');
  const focusCalls = countFocusCalls(win, btn);

  btn.click();
  assert.equal(input.type, 'text', 'click reveals the password');
  assert.equal(btn.getAttribute('aria-label'), 'Hide password',
    'accessible name must not desync from the revealed state when icons are absent');
  assert.equal(focusCalls(), 1, 'handler explicitly restores focus even without icons');

  btn.click();
  assert.equal(input.type, 'password', 'second click masks again');
  assert.equal(btn.getAttribute('aria-label'), 'Show password', 'label flips back to Show');
  assert.equal(focusCalls(), 2, 'focus restored again on the way back');

  const missingBtn = win.document.querySelector('.toggle-password[data-target="no-such-input"]');
  const missingFocus = countFocusCalls(win, missingBtn);
  missingBtn.click();
  assert.equal(missingBtn.getAttribute('aria-label'), 'Show password',
    'a toggle with a missing target must not mutate its label');
  assert.equal(missingFocus(), 0, 'a toggle with a missing target must not steal focus');
  assert.equal(input.type, 'password', 'missing-target click leaves the password field untouched');
});
