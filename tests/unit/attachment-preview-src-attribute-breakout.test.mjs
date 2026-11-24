// Security regression: the attachment preview renderer interpolated the
// preview URL into `src="..."` with `sanitizeUrl(...)` alone. sanitizeUrl gates
// the scheme but does NOT escape quotes for the attribute context: the WHATWG
// URL parser leaves a literal `"` in a host component untouched. A URL that
// survives sanitizeUrl can therefore break out of
//   <img src="${sanitizeUrl(url)}" alt="...">
// and install an inline handler. The fix routes the URL through the static
// escapeAttribute(sanitizeUrl(...)) pair. Scalar/boolean checks only: no DOM
// deep-diffs or markup snapshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const CLIENT = new URL('../../', import.meta.url);
const TARGET = 'src/js/app/attachments.js';

// ---------------------------------------------------------------------------
// Static invariant: the src sink must escape the sanitized URL for its context.
// ---------------------------------------------------------------------------
test('attachment preview src sinks the sanitized URL through escapeAttribute', () => {
  const source = fs.readFileSync(new URL(TARGET, CLIENT), 'utf8');
  assert.match(source, /src="\$\{escapeAttribute\(sanitizeUrl\(url\)\)\}"/,
    `${TARGET} must escape the sanitized preview URL for the src attribute`);
  assert.doesNotMatch(source, /src="\$\{sanitizeUrl\(url\)\}"/,
    `${TARGET} must not interpolate a raw sanitized URL into src`);
});

// ---------------------------------------------------------------------------
// Runtime: with the mutable bridges clobbered, show the raw expression is
// genuinely exploitable and the static pair neutralizes the same payload.
// ---------------------------------------------------------------------------
const ATTACK_URL = 'https://x"onerror="window.__pwned=1".example.com/preview.png';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const identity = (v) => String(v ?? '');
// Use a distinct sentinel for the sanitizeUrl bridge, not `identity`: the
// static sanitizer legitimately preserves this URL's quote (see the header),
// so an identity bridge returns the *same* string and the non-delegation
// guard below fails vacuously. A sentinel makes that guard meaningful.
window.sanitizeUrl = () => 'CLOBBERED_BRIDGE';
window.escapeHtml = identity;
window.escapeAttribute = identity;

const { sanitizeUrl, escapeAttribute } = await import('../../src/js/ui/sanitize.js');

test('the hostile quote survives sanitizeUrl (non-vacuous)', () => {
  const safe = sanitizeUrl(ATTACK_URL);
  assert.ok(safe.includes('"'), 'the URL parser leaves a literal quote in the host');
  assert.match(safe, /onerror=/, 'the handler text survives the scheme allow-list');
  assert.notEqual(safe, window.sanitizeUrl(ATTACK_URL),
    'the static sanitizer does not delegate to the clobbered bridge');
});

test('raw sanitizeUrl in an img src is exploitable (the pre-fix expression)', () => {
  const el = window.document.createElement('div');
  el.innerHTML = `<img src="${sanitizeUrl(ATTACK_URL)}" alt="preview">`;
  const img = el.querySelector('img');
  assert.ok(img, 'an image is still rendered');
  assert.equal(img.hasAttribute('onerror'), true,
    'the literal quote must break out of the src attribute and install a handler');
});

test('escapeAttribute(sanitizeUrl(...)) in an img src cannot install a handler', () => {
  const el = window.document.createElement('div');
  el.innerHTML = `<img src="${escapeAttribute(sanitizeUrl(ATTACK_URL))}" alt="preview">`;
  const img = el.querySelector('img');
  assert.ok(img, 'the preview image is still rendered');
  assert.equal(img.hasAttribute('onerror'), false, 'no injected event handler');
  assert.match(el.innerHTML, /&quot;onerror=/, 'the quote is entity-encoded in the attribute');
  assert.equal(window.__pwned, undefined, 'no injected handler may run');
});
