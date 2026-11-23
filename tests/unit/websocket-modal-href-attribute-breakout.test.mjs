// Security regression: the security-logout and certificate-warning modals in
// websocket.js build an <a href="..."> through `sanitizeUrl(...)` only.
// sanitizeUrl enforces the scheme allow-list but does NOT escape quotes for the
// attribute context: the WHATWG URL parser leaves a literal `"` in a host
// component untouched. A deploy/account-controlled API base such as
//   https://x"onmouseover="window.__pwned=1".example.com/api/v1
// therefore survives sanitizeUrl with its quotes intact and breaks out of
//   <a href="${helpUrl}" ...>
// to install an inline handler. The fix routes both URLs through the static
// escapeAttribute(sanitizeUrl(...)) pair. Scalar/boolean checks only: no DOM
// deep-diffs or markup snapshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

// Clobber the mutable bridges with identity functions. The module under test
// must rely on its static sanitize.js imports, not these globals.
const identity = (v) => String(v ?? '');
window.sanitizeUrl = identity;
window.escapeHtml = identity;
window.escapeAttribute = identity;

await import('../../src/js/websocket.js');
const WebSocketManager = window.WebSocketManager;
WebSocketManager.disconnect = () => {};

// The quote sits in the host component, where the URL parser does not
// percent-encode it. `sanitizeUrl` returns this with the quotes still literal.
const ATTACK_BASE = 'https://x"onmouseover="window.__pwned=1".example.com/api/v1';
const BENIGN_BASE = 'https://api.example/api/v1';

function setBase(baseUrl) {
  globalThis.PlexiAPI = { baseUrl };
  window.PlexiAPI = globalThis.PlexiAPI;
}

function renderLogout() {
  document.getElementById('security-logout-modal')?.remove();
  WebSocketManager.handleSecurityLogout({ message: 'Session invalidated' });
  return document.getElementById('security-logout-modal');
}

test('security-logout help link cannot break out of href via an API base quote', () => {
  setBase(ATTACK_BASE);
  const modal = renderLogout();
  assert.ok(modal, 'security logout modal rendered');
  const link = modal.querySelector('a[href]');
  assert.ok(link, 'the help link is still rendered');
  assert.equal(link.hasAttribute('onmouseover'), false,
    'no inline event handler may be injected from the API base URL');
  assert.equal(String(modal.innerHTML).includes('&quot;onmouseover='), true,
    'the quote must be entity-encoded in the attribute, not left literal');
  assert.equal(window.__pwned, undefined, 'no injected handler may run');
});

test('security-logout help link follows a base URL change (account/server switch isolation)', () => {
  setBase(ATTACK_BASE);
  renderLogout();
  // Switch identity/server: the next render must use the new base and must not
  // reuse a stale (or still-dangerous) URL from the memoized sanitizer.
  setBase(BENIGN_BASE);
  const modal = renderLogout();
  const link = modal.querySelector('a[href]');
  assert.ok(link, 'help link present after the switch');
  assert.equal(link.getAttribute('href').startsWith('https://api.example/docs/api/security-logout'), true,
    'the link reflects the new base URL');
  assert.equal(link.getAttribute('href').includes('onmouseover'), false,
    'the previous account/server payload must not leak into the new link');
  assert.equal(document.querySelectorAll('#security-logout-modal').length, 1,
    'a single modal is shown after the switch');
});

test('certificate-warning Open Server link cannot break out of href via a server URL quote', () => {
  document.getElementById('cert-warning-modal')?.remove();
  WebSocketManager.showCertificateWarning('https://x"onmouseover="window.__pwned=1".example.com');
  const modal = document.getElementById('cert-warning-modal');
  assert.ok(modal, 'certificate warning modal rendered');
  const link = modal.querySelector('a[href]');
  assert.ok(link, 'the Open Server link is still rendered');
  assert.equal(link.hasAttribute('onmouseover'), false,
    'no inline event handler may be injected from the server URL');
  assert.equal(String(modal.innerHTML).includes('&quot;onmouseover='), true,
    'the quote must be entity-encoded in the attribute, not left literal');
  assert.equal(window.__pwned, undefined, 'no injected handler may run');
});
