// Audit of secret reveal/masking toggles: login.js and register.js swap the
// toggle's aria-label ("Show password" <-> "Hide password") along with the
// input type and eye icons, and settings/applications keeps its Reveal/Hide
// button text + aria-pressed in sync. reset-password-page.js swapped the
// input type and icons but never updated aria-label, so a screen-reader
// user activating the toggle kept hearing "Show password" while the
// password was on screen (and vice versa). The accessible name must track
// the next action on both shipped copies (src/ and public/).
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

async function loadResetPage(scriptPath) {
  const win = new Window({ url: 'https://host.example/reset-password.html' });
  installBrowserGlobals(win);
  win.document.body.innerHTML = `
    <form id="reset-password-form">
      <input id="token" type="hidden" value="">
      <label for="password">New Password</label>
      <div class="password-input-wrapper">
        <input id="password" type="password" value="CorrectHorse9!">
        <button type="button" class="toggle-password" data-target="password"
          aria-label="Show password">
          <i class="ph ph-eye eye-icon"></i>
          <i class="ph ph-eye-slash eye-off-icon hidden"></i>
        </button>
      </div>
      <input id="confirm-password" type="password" value="CorrectHorse9!">
      <div id="error-message" role="alert"></div>
      <button id="submit-btn" type="submit">Reset Password</button>
    </form>`;
  globalThis.fetch = async () => ({ json: async () => ({ error: { message: 'stop' } }) });
  loadSeq += 1;
  await import(`${pathToFileURL(scriptPath).href}?reset-toggle=${loadSeq}`);
  installBrowserGlobals(win);
  return win;
}

for (const [label, rel] of [
  ['src copy', 'src/js/reset-password-page.js'],
  ['public copy', 'public/js/reset-password-page.js'],
]) {
  test(`reset-password toggle (${label}) keeps aria-label in sync with visibility`, async () => {
    const win = await loadResetPage(resolve(ROOT, rel));
    const input = win.document.getElementById('password');
    const btn = win.document.querySelector('.toggle-password');
    const eye = btn.querySelector('.eye-icon');
    const eyeOff = btn.querySelector('.eye-off-icon');

    assert.equal(input.type, 'password', 'starts masked');
    assert.equal(btn.getAttribute('aria-label'), 'Show password', 'starts as Show');

    btn.click();
    assert.equal(input.type, 'text', 'click reveals the password');
    assert.equal(input.value, 'CorrectHorse9!', 'revealing keeps the typed value');
    assert.equal(btn.getAttribute('aria-label'), 'Hide password',
      'accessible name must flip to the next action (Hide) once revealed');
    assert.equal(eye.classList.contains('hidden'), true, 'eye hidden while revealed');
    assert.equal(eyeOff.classList.contains('hidden'), false, 'eye-off shown while revealed');

    btn.click();
    assert.equal(input.type, 'password', 'second click masks again');
    assert.equal(btn.getAttribute('aria-label'), 'Show password',
      'accessible name flips back to Show once masked');
    assert.equal(eye.classList.contains('hidden'), false);
    assert.equal(eyeOff.classList.contains('hidden'), true);
  });
}
