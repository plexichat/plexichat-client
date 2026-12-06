// A11y regression (WCAG 4.1.3 Status Messages): showBotToken() wrote its
// "Failed to load token" copy (API failure / permission denial / network
// error) into plain <span id="bot-token-value"> with no role=alert and no
// aria-live, so screen readers were never told the async fetch failed. The
// error paint path now applies assertive alert semantics to that node, and
// maskTokenDisplay() strips them again so the masked secret / loading /
// one-time info copy is never re-announced as an error.
// Scalar / attribute assertions only; no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const SRC = readFileSync(
  process.env.PLEXICHAT_APPLICATIONS_JS
    || new URL('../../src/js/settings/applications/index.js', import.meta.url),
  'utf8',
);

test('the error paint path sets assertive alert semantics on the token span', () => {
  const helperStart = SRC.indexOf('function showTokenError(message) {');
  assert.notEqual(helperStart, -1, 'shared error paint helper must exist');
  const helper = SRC.slice(helperStart, SRC.indexOf('\n}', helperStart) + 2);
  assert.match(helper, /setAttribute\('role', 'alert'\)/, 'error node is an alert region');
  assert.match(helper, /setAttribute\('aria-live', 'assertive'\)/, 'error is announced assertively');
  assert.doesNotMatch(helper, /aria-live="off"/, 'live region must not be silenced');
  assert.equal((helper.match(/setAttribute\('aria-live'/g) || []).length, 1, 'exactly one aria-live set');
  assert.equal((helper.match(/setAttribute\('role'/g) || []).length, 1, 'exactly one role set');
});

test('both API-failure and caught-network-error branches paint through the helper', () => {
  const calls = SRC.match(/showTokenError\('Failed to load token'\)/g) || [];
  assert.equal(calls.length, 2, 'result.error branch and catch branch both announce');
  assert.doesNotMatch(SRC, /tokenDisplay\.textContent = 'Failed to load token'/,
    'no unannounced plain inline failure paint remains');
  assert.match(SRC, /await PlexiAPI\.getBotToken\(appId\)/, 'failure follows an async round-trip');
});

test('maskTokenDisplay clears the alert attributes so success is not re-announced', () => {
  const start = SRC.indexOf('function maskTokenDisplay() {');
  assert.notEqual(start, -1, 'mask helper must exist');
  const fn = SRC.slice(start, SRC.indexOf('export function clearBotToken', start));
  assert.match(fn, /removeAttribute\('role'\)/, 'stale alert role removed on reset');
  assert.match(fn, /removeAttribute\('aria-live'\)/, 'stale aria-live removed on reset');
});

// ---- runtime attribute checks (no DOM deep-diff) ----
const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
win.renderInlineLoading = (msg) => `<span>${msg}</span>`;
win.renderSpinner = () => '<span class="spinner"></span>';
win.showToast = () => {};
win.copyToClipboard = () => {};
win.confirm = () => true;

const { PlexiAPI } = await import('../../src/js/api.js');
let tokenFor = () => Promise.resolve({ token: 'secret' });
PlexiAPI.getBotToken = (appId) => tokenFor(appId);

const { showBotToken, setupApplicationHandlers } = await import(
  '../../src/js/settings/applications/index.js'
);

function resetDom() {
  document.body.innerHTML = `
    <div id="app-token-container" class="hidden">
      <span id="bot-token-value"></span>
      <p id="bot-token-onetime-hint" class="hidden"></p>
      <button id="copy-token-btn"></button>
      <button id="reveal-token-btn"></button>
      <button id="regenerate-token-btn"></button>
    </div>
  `;
  setupApplicationHandlers();
}

test('an API failure sets role=alert and aria-live=assertive on the error node', async () => {
  resetDom();
  tokenFor = () => Promise.resolve({ error: { code: 500, message: 'Server error' } });
  await showBotToken('app-1');
  const el = document.getElementById('bot-token-value');
  assert.equal(el.textContent, 'Failed to load token');
  assert.equal(el.getAttribute('role'), 'alert');
  assert.equal(el.getAttribute('aria-live'), 'assertive');
});

test('a thrown network error also announces the failure', async () => {
  resetDom();
  tokenFor = () => Promise.reject(new Error('offline'));
  await showBotToken('app-1');
  const el = document.getElementById('bot-token-value');
  assert.equal(el.textContent, 'Failed to load token');
  assert.equal(el.getAttribute('role'), 'alert');
  assert.equal(el.getAttribute('aria-live'), 'assertive');
});

test('a successful fetch leaves no alert semantics on the masked token', async () => {
  resetDom();
  tokenFor = () => Promise.resolve({ token: 'fresh-secret' });
  await showBotToken('app-1');
  const el = document.getElementById('bot-token-value');
  assert.notEqual(el.textContent, 'Failed to load token', 'success shows the masked token, not an error');
  assert.equal(el.getAttribute('role'), null);
  assert.equal(el.getAttribute('aria-live'), null);
});
