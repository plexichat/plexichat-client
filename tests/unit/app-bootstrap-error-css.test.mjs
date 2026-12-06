/**
 * Bootstrap-failure alert — scalar CSS-text assertions only.
 *
 * showBootstrapError() (src/js/app/connection.js) paints the load-failure panel
 * with `className = "empty-state app-bootstrap-error"`. The modifier had no CSS
 * rule anywhere in the committed tree: its <h2> heading escaped the
 * `.empty-state strong, .empty-state h3` rule and inherited the muted
 * empty-state ink, so a hard failure read like an ordinary "nothing here"
 * state. main-content.css now gives the alert themed error ink and a quiet
 * token-backed error surface. Scalar assertions only — no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/main-content.css').replace(/\/\*[\s\S]*?\*\//g, '');
const variables = read('../../src/css/base/variables.css');
const js = read('../../src/js/app/connection.js');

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

test('connection.js emits the app-bootstrap-error modifier (non-vacuity)', () => {
  assert.match(js, /state\.className = "empty-state app-bootstrap-error"/,
    'the bootstrap alert must emit the classed modifier');
  assert.match(js, /setAttribute\("role", "alert"\)/, 'the alert keeps role=alert');
  assert.match(js, /createElement\("h2"\)/, 'the heading is an h2, outside the shared h3 rule');
});

test('the modifier has a rule of its own', () => {
  assert.doesNotThrow(() => blockFor('.app-bootstrap-error'));
  assert.doesNotThrow(() => blockFor('.app-bootstrap-error h2'));
});

test('the alert gets a quiet token-backed error surface', () => {
  const rule = blockFor('.app-bootstrap-error');
  assert.match(rule, /border:\s*1px solid color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*var\(--border\)\s*\)\s*;/, 'themed error border');
  assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token radius');
  assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--error\)\s+\d+%,\s*transparent\s*\)\s*;/, 'quiet error tint');
});

test('the heading escapes UA default size and carries error ink', () => {
  const rule = blockFor('.app-bootstrap-error h2');
  assert.match(rule, /margin:\s*0\s*;/, 'reset UA heading margin');
  assert.match(rule, /color:\s*var\(--error\)\s*;/, 'themed error ink');
  assert.match(rule, /font-size:\s*var\(--text-base\)\s*;/, 'token size matching other empty-state headings');
  assert.match(rule, /font-weight:\s*600\s*;/, 'matching heading weight');
});

test('fix uses only theme tokens (no hard-coded colours)', () => {
  const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  for (const sel of ['.app-bootstrap-error', '.app-bootstrap-error h2']) {
    assert.doesNotMatch(blockFor(sel), noHex, `${sel} must stay theme-aware`);
  }
});

test('referenced tokens exist in the design system', () => {
  for (const token of ['--error', '--border', '--radius', '--text-base']) {
    assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
  }
});

test('shared empty-state layout remains intact', () => {
  assert.match(blockFor('.empty-state'), /display:\s*flex\s*;/);
  assert.match(blockFor('.empty-state p'), /font-size:\s*var\(--text-sm\)\s*;/);
});
