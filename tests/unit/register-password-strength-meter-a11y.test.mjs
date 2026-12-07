// The registration password-strength indicator used to communicate progress
// only visually: the .satisfied class drove a colour change and a CSS ::before
// check/cross icon, leaving assistive tech with no programmatic strength value
// or text status. This covers the meter semantics and that the scalar value
// tracks the number of satisfied requirements as the user types.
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
  await import(`../../src/js/register.js?regmeter=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win) {
  win.document.body.innerHTML = `
    <form id="register-form">
      <input id="server-address" value="">
      <input id="password" type="password" value="">
      <input id="confirm-password" type="password" value="">
    </form>
    <div id="password-requirements" class="password-requirements">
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

function satisfiedCount(win) {
  return Array.from(win.document.querySelectorAll('#password-requirements .requirement'))
    .filter((row) => row.classList.contains('satisfied')).length;
}

function type(win, value) {
  const password = win.document.getElementById('password');
  password.value = value;
  password.dispatchEvent(new win.Event('input', { bubbles: true }));
}

test('password-strength requirements expose meter semantics with a live scalar value', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  await api.initRegisterPage();

  const meter = win.document.getElementById('password-requirements');
  assert.equal(meter.getAttribute('role'), 'meter', 'strength indicator exposes the meter role');
  assert.equal(meter.getAttribute('aria-valuemin'), '0');
  assert.equal(meter.getAttribute('aria-valuemax'), String(REQUIREMENT_KEYS.length));
  assert.equal(meter.getAttribute('aria-valuenow'), '0', 'empty password starts at zero');
  assert.equal(meter.getAttribute('aria-valuetext'), '0 of 5 password requirements met',
    'a text status accompanies the scalar value');

  // Partially strong: length + lowercase only -> 2 of 5.
  type(win, 'abcdefghijkl');
  assert.equal(satisfiedCount(win), 2);
  assert.equal(meter.getAttribute('aria-valuenow'), '2', 'scalar follows satisfied requirement count');
  assert.equal(meter.getAttribute('aria-valuetext'), '2 of 5 password requirements met');

  // Fully strong -> 5 of 5.
  type(win, 'Abcdef12345!');
  assert.equal(satisfiedCount(win), 5);
  assert.equal(meter.getAttribute('aria-valuenow'), '5');
  assert.equal(meter.getAttribute('aria-valuetext'), '5 of 5 password requirements met');

  // Weakening again lowers the scalar, so aria-valuenow never goes stale.
  type(win, '');
  assert.equal(meter.getAttribute('aria-valuenow'), '0');
  assert.equal(meter.getAttribute('aria-valuetext'), '0 of 5 password requirements met');
  assert.equal(meter.getAttribute('aria-valuenow'), String(satisfiedCount(win)),
    'aria-valuenow always matches the visual satisfied state');
});
