/**
 * Reusable error-state icon styling guard.
 *
 * src/js/ui/error-state.js emits a decorative <div class="pcx-error-state-icon">
 * holding the warning glyph. The class had no rule anywhere in the committed
 * cascade, so the glyph rendered at the state container's default inline size
 * while the sibling empty-state icon (.pcx-empty-state-icon) got a prominent
 * token-sized treatment. Scalar CSS/JS assertions only -- no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/states.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/ui/error-state.js');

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

test('error state emits the previously unruled icon element', () => {
  assert.match(js, /iconEl\.className = 'pcx-error-state-icon'/, 'icon element carries the class');
  assert.match(js, /iconEl\.setAttribute\('aria-hidden', 'true'\)/, 'icon is decorative');
});

test('error-state icon gets a token-backed themed badge', () => {
  const rule = blockFor('.pcx-error-state-icon');
  assert.match(rule, /display:\s*grid\s*;/, 'badge is a grid box');
  assert.match(rule, /place-items:\s*center\s*;/, 'glyph is centered on both axes');
  assert.match(rule, /width:\s*var\(--space-12\)\s*;/, 'token-backed width');
  assert.match(rule, /height:\s*var\(--space-12\)\s*;/, 'token-backed height');
  assert.match(rule, /border-radius:\s*var\(--radius-full\)\s*;/, 'token-backed round badge');
  assert.match(rule, /background:\s*color-mix\(\s*in srgb,\s*var\(--danger\)/, 'themed danger wash');
  assert.match(rule, /font-size:\s*var\(--text-2xl\)\s*;/, 'token-backed glyph size');
  assert.match(rule, /line-height:\s*1\s*;/, 'glyph line box');
});

test('error-state icon rule introduces no hard-coded colours', () => {
  assert.doesNotMatch(blockFor('.pcx-error-state-icon'), /#[0-9a-fA-F]{3,8}\b/, 'badge stays theme-aware');
});
