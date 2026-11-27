/**
 * Friends QR-scanner status copy guard.
 *
 * src/js/friends/qr.js emits its scanner status messages as an inline
 * `<span class="status-text">…</span>` ("Starting camera...", "Point camera
 * at a QR code", "Camera access denied", "Click to start camera", ...). That
 * class had no rule anywhere in the committed cascade, so the status label
 * rendered as flat inherited body text with no token-backed type treatment.
 * This guard asserts the friends stylesheet now gives `.status-text` a
 * distinct, token-driven label style — without touching colour, which the
 * `.qr-scanner-status.success` / `.qr-scanner-status.error` parent rules own.
 * Scalar CSS/JS text assertions only: no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/friends.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/friends/qr.js');

/** Declaration block of an exact `selector { ... }` rule. */
function blockFor(selector) {
  const marker = `${selector} {`;
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return css.slice(open + 1, close);
}

test('friends QR scanner emits the previously unruled status-text span', () => {
  assert.match(js, /<span class="status-text">/, 'scanner emits .status-text spans');
  assert.match(js, /Point camera at a QR code/, 'scanner status copy present');
  assert.match(js, /Camera access denied/, 'scanner error status copy present');
});

test('status-text gets a token-backed label treatment', () => {
  const rule = blockFor('.status-text');
  assert.match(rule, /font-weight:\s*var\(--weight-medium\)\s*;/, 'token-backed weight');
  assert.match(rule, /line-height:\s*var\(--leading-snug\)\s*;/, 'token-backed leading');
});

test('status-text rule leaves parent-owned colour and size untouched', () => {
  const rule = blockFor('.status-text');
  assert.doesNotMatch(rule, /(^|[;\s])color\s*:/, 'do not mask parent success/error tone');
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b/, 'no hard-coded colours');
});
