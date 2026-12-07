/**
 * Squircle geometry for the federated-Join request toast card.
 *
 * `.Join-request-notification .notification-content` is the floating card
 * that announces an incoming federated Join. Its corner radius was the
 * literal `16px`, which matched no design token and missed the squircle
 * treatment the rest of the Join UI already uses (`.Join-item` opts in via
 * `--sq` + `corner-shape`). The `--sq-lg` preset is exactly 16px, so the swap
 * preserves box geometry while giving the toast card squircle corners.
 * Scalar CSS/attribute assertions only -- no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/join.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');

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

test('join request toast card uses the squircle radius token and corner smoothing', () => {
  const rule = blockFor('.Join-request-notification .notification-content');
  assert.match(rule, /border-radius:\s*var\(--sq-lg\)\s*;/, 'radius comes from the --sq-lg preset');
  assert.match(rule, /corner-shape:\s*var\(--corner-smoothing\)\s*;/, 'card opts into squircle corners');
  assert.doesNotMatch(rule, /border-radius:\s*16px\s*;/, 'no hard-coded radius remains');
  assert.match(rule, /display:\s*flex\b/, 'toast row layout unchanged');
});

test('--sq-lg keeps the previous 16px geometry and corner token is defined', () => {
  assert.match(variables, /--sq-lg:\s*16px\s*;/, '--sq-lg equals the replaced literal radius');
  assert.match(variables, /--corner-smoothing\s*:/, 'corner smoothing token exists');
});
