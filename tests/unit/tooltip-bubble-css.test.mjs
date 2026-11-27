/**
 * Accessible tooltip bubble styling guard.
 *
 * src/js/ui/tooltip.js:attachTooltip() emits a <div class="pcx-tooltip
 * pcx-tooltip--top|bottom" role="tooltip" hidden>, positions it with
 * viewport-relative inline left/top and toggles `hidden` for visibility. The
 * `pcx-tooltip` class had no rule anywhere in the committed cascade (only the
 * legacy `.tooltip` class did), so the bubble rendered as a static, unstyled
 * block at the end of <body> with its offsets ignored. Scalar CSS/JS
 * assertions only -- no DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/tooltips.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/ui/tooltip.js');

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

test('the tooltip component emits the previously unruled bubble class', () => {
  assert.match(js, /tooltip\.className = `pcx-tooltip pcx-tooltip--\$\{placement\}`/, 'bubble carries the class');
  assert.match(js, /tooltip\.setAttribute\('role', 'tooltip'\)/, 'bubble is a tooltip');
  assert.match(js, /tooltip\.hidden = (true|false)/, 'visibility is driven by the hidden attribute');
  assert.match(js, /tooltip\.style\.left = `\$\{left\}px`/, 'bubble is positioned with viewport coordinates');
});

test('tooltip bubble is a fixed, elevated, token-backed surface', () => {
  const rule = blockFor('.pcx-tooltip');
  assert.match(rule, /position:\s*fixed\s*;/, 'viewport-relative inline offsets must apply');
  assert.match(rule, /z-index:\s*var\(--z-tooltip\)\s*;/, 'stacks above app chrome via token');
  assert.match(rule, /background:\s*var\(--bg-elevated\)\s*;/, 'themed elevated surface');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'themed primary ink');
  assert.match(rule, /border:\s*1px solid var\(--border\)\s*;/, 'themed border');
  assert.match(rule, /border-radius:\s*var\(--radius\)\s*;/, 'token-backed radius');
  assert.match(rule, /padding:\s*6px 10px\s*;/, 'compact bubble padding');
  assert.match(rule, /font-size:\s*var\(--text-xs\)\s*;/, 'token-backed glyph size');
  assert.match(rule, /box-shadow:\s*var\(--shadow-base\)\s*;/, 'token-backed elevation');
  assert.match(rule, /pointer-events:\s*none\s*;/, 'bubble never steals pointer events');
});

test('tooltip rule keeps hidden toggling intact and introduces no hard-coded colours', () => {
  const rule = blockFor('.pcx-tooltip');
  assert.doesNotMatch(rule, /\bdisplay\s*:/, 'must not override the hidden attribute display:none');
  assert.doesNotMatch(rule, /#[0-9a-fA-F]{3,8}\b|oklch\(|rgb\(/i, 'surface stays theme-aware');
});

test('legacy tooltip surface remains intact', () => {
  const rule = blockFor('.tooltip');
  assert.match(rule, /position:\s*absolute\s*;/, 'legacy bubble positioning preserved');
  assert.match(rule, /z-index:\s*var\(--z-tooltip\)\s*;/, 'legacy bubble still stacks via token');
});
