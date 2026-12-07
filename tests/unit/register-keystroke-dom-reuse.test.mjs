// The registration form's live validation ran on every keystroke and used to
// re-query the same static nodes (and re-parse five icon HTML fragments) for
// each input event. This covers the cached-node path: the handlers must stop
// querying the DOM per keystroke while still updating the exact same UI state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
const REQUIREMENT_KEYS = ['length', 'uppercase', 'lowercase', 'digit', 'special'];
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
  await import(`../../src/js/register.js?regperf=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <input id="server-address" value="">
      <input id="password" type="password" value="">
      <input id="confirm-password" type="password" value="">
    </form>
    <div id="password-requirements">
      ${REQUIREMENT_KEYS.map((key) => `
        <div class="requirement" data-req="${key}"><span class="req-icon"></span></div>`).join('')}
    </div>
    <div id="confirm-password-group"><span class="hint">Re-enter the password to confirm</span></div>
    <div id="error-message"></div><div id="server-status-dot"></div>`;
  win.PlexiAPI = {
    token: null, init() {}, _getAccessToken() { return null; }, _setAccessToken() {},
    async request() { return {}; },
  };
}

test('live password validation reuses cached field nodes across keystrokes', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  await api.initRegisterPage();

  const counts = { requirementQuery: 0, hintQuery: 0, fieldLookup: 0 };
  const realQuerySelectorAll = win.document.querySelectorAll.bind(win.document);
  win.document.querySelectorAll = (selector) => {
    if (selector === '#password-requirements .requirement') counts.requirementQuery += 1;
    if (selector === '#confirm-password-group .hint') counts.hintQuery += 1;
    return realQuerySelectorAll(selector);
  };
  const realGetElementById = win.document.getElementById.bind(win.document);
  win.document.getElementById = (id) => {
    if (id === 'password' || id === 'confirm-password' || id === 'confirm-password-group') {
      counts.fieldLookup += 1;
    }
    return realGetElementById(id);
  };

  // Grab the controls through the unpatched lookups so the benchmark counts
  // only work done by the handlers themselves.
  const password = realGetElementById('password');
  const confirm = realGetElementById('confirm-password');
  const group = realGetElementById('confirm-password-group');
  const hint = win.document.querySelector('#confirm-password-group .hint');

  for (let i = 0; i < 40; i += 1) {
    const value = i % 2 === 0 ? 'Abcdef12345!' : '';
    password.value = value;
    password.dispatchEvent(new win.Event('input', { bubbles: true }));
    confirm.value = value;
    confirm.dispatchEvent(new win.Event('input', { bubbles: true }));
  }

  assert.equal(counts.requirementQuery === 0, true,
    'requirement rows must be resolved once at setup, not per keystroke');
  assert.equal(counts.hintQuery === 0, true,
    'the confirm hint must be resolved once at setup, not per keystroke');
  assert.equal(counts.fieldLookup === 0, true,
    'the password fields must be resolved once at setup, not per keystroke');

  // Correctness: the last iteration supplied the empty (weak) value.
  const rows = Array.from(realQuerySelectorAll('#password-requirements .requirement'));
  assert.equal(rows.length === REQUIREMENT_KEYS.length, true);
  assert.equal(rows.every((row) => row.classList.contains('satisfied') === false), true,
    'weak password must leave every requirement unsatisfied');
  assert.equal(rows.every((row) => row.querySelector('.req-icon').childElementCount === 0), true,
    'CSS ::before draws the icon; no <i> fragment may be re-parsed per keystroke');

  password.value = 'Abcdef12345!';
  password.dispatchEvent(new win.Event('input', { bubbles: true }));
  confirm.value = 'Abcdef12345!';
  confirm.dispatchEvent(new win.Event('input', { bubbles: true }));
  assert.equal(rows.every((row) => row.classList.contains('satisfied')), true,
    'strong password must satisfy every requirement');
  assert.equal(group.classList.contains('match'), true);
  assert.equal(group.classList.contains('mismatch'), false);
  assert.equal(hint.textContent === 'Passwords match', true);
  assert.equal(counts.requirementQuery === 0 && counts.hintQuery === 0 && counts.fieldLookup === 0, true,
    'correctness updates must not reintroduce per-keystroke DOM queries');
});
