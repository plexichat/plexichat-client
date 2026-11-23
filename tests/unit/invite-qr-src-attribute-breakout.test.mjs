// Security regression: generateInviteQRCode() in the server join screen builds
// the invite QR <img src="..."> through the clobberable `window.sanitizeUrl`
// bridge alone. sanitizeUrl gates the scheme but does NOT escape quotes for the
// attribute context: the WHATWG URL parser leaves a literal `"` in a host
// component untouched. A deploy-controlled API base such as
//   https://x"onmouseover="window.__pwned=1".example.com/api/v1
// survives sanitizeUrl with its quotes intact and breaks out of
//   <img src="${window.sanitizeUrl(qrApiUrl)}" ...>
// to install an inline handler. The fix uses the static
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

const { generateInviteQRCode } = await import(
  '../../src/js/modules/servers/parts/server-join-ui.js'
);

// The quote sits in the host component, where the URL parser does not
// percent-encode it. `sanitizeUrl` returns this with the quotes still literal.
const ATTACK_BASE = 'https://x"onmouseover="window.__pwned=1".example.com/api/v1';
const BENIGN_BASE = 'https://api.example/api/v1';

function renderQr(baseUrl) {
  globalThis.PlexiAPI = { baseUrl };
  window.PlexiAPI = globalThis.PlexiAPI;
  document.getElementById('invite-qr-code')?.remove();
  const container = document.createElement('div');
  container.id = 'invite-qr-code';
  document.body.appendChild(container);
  generateInviteQRCode('invite-123');
  return container;
}

test('invite QR src cannot break out of the attribute via an API base quote', () => {
  const container = renderQr(ATTACK_BASE);
  const img = container.querySelector('img');
  assert.ok(img, 'the invite QR image is still rendered');
  assert.equal(img.hasAttribute('onmouseover'), false,
    'no inline event handler may be injected from the API base URL');
  assert.equal(String(container.innerHTML).includes('&quot;onmouseover='), true,
    'the quote must be entity-encoded in the attribute, not left literal');
  assert.equal(window.__pwned, undefined, 'no injected handler may run');
});

test('invite QR src follows a base URL change (server switch isolation)', () => {
  renderQr(ATTACK_BASE);
  const container = renderQr(BENIGN_BASE);
  const img = container.querySelector('img');
  assert.ok(img, 'QR image present after the switch');
  const src = img.getAttribute('src');
  assert.equal(src.startsWith('https://api.example/'), true,
    'the image reflects the new base URL');
  assert.equal(src.includes('onmouseover'), false,
    'the previous payload must not leak into the new image');
  assert.equal(document.querySelectorAll('#invite-qr-code').length, 1,
    'a single QR container remains');
});
