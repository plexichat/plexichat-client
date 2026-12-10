// Audit of the remaining password visibility toggles for aria/focus/state
// sync. login.js flips type + icons + aria-label, guards its target/icons,
// and explicitly keeps focus on the toggle (some browsers drop focus to
// <body> when an input's type changes). register.js guards and flips the
// label but never restores focus. reset-password-page.js — in BOTH shipped
// copies (src/ and public/, byte-identical) — flipped type + icons + label
// but (a) never restored focus, and (b) dereferenced the target input and
// both icons unguarded AFTER flipping input.type: with the icons absent
// the handler threw mid-flip, leaving the password revealed while the
// accessible name still announced "Show password" (verified pre-fix:
// type "text", aria-label unchanged).
//
// The fix brings both reset copies to login parity: bail out before any
// mutation when the target is missing, guard the icon toggles, and call
// btn.focus() so the toggle stays the keyboard target across the flip.
//
// Assertions stay scalar/attribute checks: no happy-dom DOM deep-diff.
// Note happy-dom preserves focus across a click on its own, so the focus
// assertions also count explicit btn.focus() calls made by the handler.

import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../..');
const BROWSER_GLOBALS = [
  'document', 'navigator', 'location', 'history', 'localStorage',
  'sessionStorage', 'Event', 'CustomEvent', 'HTMLElement',
];

function installBrowserGlobals(win) {
  const define = (key, value) => {
    try {
      Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
    } catch { /* accessor-only builtins cannot always be redefined */ }
  };
  define('window', win);
  for (const key of BROWSER_GLOBALS) {
    if (win[key] !== undefined) define(key, win[key]);
  }
}

let loadSeq = 0;

async function loadResetPage(scriptPath, btnInner) {
  const win = new Window({ url: 'https://host.example/reset-password.html' });
  installBrowserGlobals(win);
  win.document.body.innerHTML = `
    <form id="reset-password-form">
      <input id="token" type="hidden" value="">
      <label for="password">New Password</label>
      <div class="password-input-wrapper">
        <input id="password" type="password" value="CorrectHorse9!">
        <button type="button" class="toggle-password" data-target="password"
          aria-label="Show password">${btnInner}</button>
      </div>
      <input id="confirm-password" type="password" value="CorrectHorse9!">
      <div id="error-message" role="alert"></div>
      <button id="submit-btn" type="submit">Reset Password</button>
    </form>`;
  globalThis.fetch = async () => ({ json: async () => ({ error: { message: 'stop' } }) });
  loadSeq += 1;
  await import(`${pathToFileURL(scriptPath).href}?reset-focus=${loadSeq}`);
  installBrowserGlobals(win);
  return win;
}

const ICONS = '<i class="ph ph-eye eye-icon"></i><i class="ph ph-eye-slash eye-off-icon hidden"></i>';

for (const [label, rel] of [
  ['src copy', 'src/js/reset-password-page.js'],
  ['public copy', 'public/js/reset-password-page.js'],
]) {
  test(`reset-password toggle (${label}) keeps focus and syncs state across the flip`, async () => {
    const win = await loadResetPage(resolve(ROOT, rel), ICONS);
    const input = win.document.getElementById('password');
    const btn = win.document.querySelector('.toggle-password');
    const eye = btn.querySelector('.eye-icon');
    const eyeOff = btn.querySelector('.eye-off-icon');

    btn.focus();
    assert.equal(win.document.activeElement === btn, true, 'precondition: toggle has focus');
    let focusCalls = 0;
    const origFocus = btn.focus.bind(btn);
    btn.focus = () => { focusCalls += 1; origFocus(); };

    btn.click();
    assert.equal(input.type, 'text', 'click reveals the password');
    assert.equal(input.value, 'CorrectHorse9!', 'revealing keeps the typed value');
    assert.equal(btn.getAttribute('aria-label'), 'Hide password', 'label flips to Hide');
    assert.equal(eye.classList.contains('hidden'), true, 'eye hidden while revealed');
    assert.equal(eyeOff.classList.contains('hidden'), false, 'eye-off shown while revealed');
    assert.equal(focusCalls, 1, 'handler explicitly restores focus to the toggle');
    assert.equal(win.document.activeElement === btn, true, 'toggle keeps focus');

    btn.click();
    assert.equal(input.type, 'password', 'second click masks again');
    assert.equal(btn.getAttribute('aria-label'), 'Show password', 'label flips back to Show');
    assert.equal(eye.classList.contains('hidden'), false);
    assert.equal(eyeOff.classList.contains('hidden'), true);
    assert.equal(focusCalls, 2, 'focus restored again on the way back');
    assert.equal(win.document.activeElement === btn, true, 'focus survives the round trip');
  });

  test(`reset-password toggle (${label}) keeps aria-label in sync even without icons`, async () => {
    const win = await loadResetPage(resolve(ROOT, rel), '');
    const input = win.document.getElementById('password');
    const btn = win.document.querySelector('.toggle-password');

    btn.click();
    assert.equal(input.type, 'text', 'click reveals the password');
    assert.equal(btn.getAttribute('aria-label'), 'Hide password',
      'accessible name must not desync from the revealed state when icons are absent');

    btn.click();
    assert.equal(input.type, 'password', 'second click masks again');
    assert.equal(btn.getAttribute('aria-label'), 'Show password', 'label flips back to Show');
  });
}
