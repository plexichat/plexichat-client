/**
 * Squircle geometry for the federated-Join row card.
 *
 * `.Join-item` is the card wrapping each active Join in the join panel. Its
 * corner radius was the literal `12px`, which matched no design token and
 * missed the squircle treatment. The `--sq` preset is exactly 12px, so the
 * swap preserves box geometry while opting the card into squircle corners.
 * String/scalar assertions only -- no DOM diff.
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

test('Join item card uses the squircle radius token and corner smoothing', () => {
  const rule = blockFor('.Join-item');
  assert.match(rule, /border-radius:\s*var\(--sq\)\s*;/, 'radius comes from the --sq preset');
  assert.match(rule, /corner-shape:\s*var\(--corner-smoothing\)\s*;/, 'card opts into squircle corners');
  assert.doesNotMatch(rule, /border-radius:\s*12px\s*;/, 'no hard-coded radius remains');
  assert.match(rule, /display:\s*flex\b/, 'row layout unchanged');
});

test('--sq preset preserves the old geometry and corner token is defined', () => {
  assert.match(variables, /--sq:\s*12px\s*;/, '--sq equals the replaced literal radius');
  assert.match(variables, /--corner-smoothing\s*:/, 'corner smoothing token exists');
});
