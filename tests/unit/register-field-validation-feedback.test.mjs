// Usability regression: a client-side registration validation failure used to
// write only a single form-level #error-message banner. The offending field
// was never flagged for assistive tech, had no inline message tied to it, and
// keyboard focus stayed on the submit button. The user was left with no
// indication of which field to fix. This asserts the user-facing feedback
// state with scalar/boolean checks (no DOM deep-diff).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const ORIGIN = 'https://host.example';
let importSeq = 0;
let requests;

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
  await import(`../../src/js/register.js?fieldfb=${importSeq}`);
  return win.PlexiRegister;
}

function fixture(win, overrides = {}) {
  const value = (id, fallback) => overrides[id] !== undefined ? overrides[id] : fallback;
  win.document.body.innerHTML = `
    <form id="register-form">
      <div class="form-group">
        <label for="server-address">Server Address</label>
        <input id="server-address" type="text" value="https://api.example.com">
      </div>
      <div class="form-group">
        <label for="username">Username</label>
        <input id="username" value="${value('username', 'alice')}">
      </div>
      <div class="form-group">
        <label for="email">Email</label>
        <input id="email" value="${value('email', 'not-an-email')}">
      </div>
      <div class="form-group">
        <label for="password">Password</label>
        <input id="password" type="password" value="${value('password', 'CorrectHorse9!')}">
      </div>
      <div class="form-group" id="confirm-password-group">
        <label for="confirm-password">Confirm Password</label>
        <input id="confirm-password" type="password" value="${value('confirm-password', 'CorrectHorse9!')}">
        <span class="hint">Re-enter the password to confirm</span>
      </div>
      <button type="submit">Create Account</button>
    </form>
    <div id="error-message" class="hidden"></div>`;
  requests = [];
  win.PlexiAPI = {
    token: null, init() {}, _getAccessToken() { return null; }, _setAccessToken() {},
    async request(method, endpoint, body) { requests.push({ method, endpoint, body }); return {}; },
  };
}

test('invalid email: inline, aria-linked, focused feedback on the email field', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win);
  const api = await loadRegister(win);
  // The module resolves the bare `document` global at call time; rebind it here
  // so a sibling test/happy-dom realm cannot leave it pointing elsewhere.
  installGlobals(win);

  await api.handleRegisterSubmit();

  const email = win.document.getElementById('email');
  const group = email.closest('.form-group');
  const inline = group ? group.querySelector('.field-error') : null;
  const describedBy = email.getAttribute('aria-describedby') || '';
  const referenced = describedBy.split(/\s+/)
    .map((id) => win.document.getElementById(id))
    .filter(Boolean);

  assert.equal(requests.length === 0, true, 'no POST must be sent with an invalid email');
  assert.equal(email.getAttribute('aria-invalid') === 'true', true,
    'the offending email field must be flagged invalid for assistive tech');
  assert.equal(describedBy.length > 0, true,
    'the email field must reference its inline error via aria-describedby');
  assert.equal(inline !== null, true, 'an inline message must be shown next to the email field');
  assert.equal(referenced.includes(inline), true,
    'aria-describedby must resolve to the inline error element');
  assert.equal(/email/i.test(inline ? inline.textContent : ''), true,
    'the inline message must say what is wrong (email)');
  assert.equal(win.document.activeElement === email, true,
    'focus must move to the first invalid field');
  assert.match(win.document.getElementById('error-message').textContent, /valid email/i,
    'the form-level banner must still carry the same message');
});

test('password mismatch: inline, aria-linked, focused feedback on confirm field', async () => {
  const win = new Window({ url: `${ORIGIN}/register.html` });
  fixture(win, { email: 'alice@example.com', 'confirm-password': 'Different9!' });
  const api = await loadRegister(win);
  installGlobals(win);

  await api.handleRegisterSubmit();

  const confirm = win.document.getElementById('confirm-password');
  const inline = confirm.closest('.form-group').querySelector('.field-error');
  const describedBy = confirm.getAttribute('aria-describedby') || '';

  assert.equal(requests.length === 0, true, 'no POST must be sent when passwords differ');
  assert.equal(confirm.getAttribute('aria-invalid') === 'true', true,
    'the confirm field must be flagged invalid');
  assert.equal(describedBy.length > 0, true,
    'the confirm field must reference its inline error via aria-describedby');
  assert.equal(inline !== null, true, 'an inline message must be shown next to the confirm field');
  assert.equal(/match/i.test(inline ? inline.textContent : ''), true,
    'the inline message must say what is wrong (passwords do not match)');
  assert.equal(win.document.activeElement === confirm, true,
    'focus must move to the confirm field');
});
