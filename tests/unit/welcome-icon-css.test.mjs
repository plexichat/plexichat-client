/**
 * Warm-up welcome-icon styling guard.
 *
 * src/js/app/init.js seeds the empty messages list with
 * `<div class="welcome-icon">…</div>` while the static welcome screen in
 * src/app.html uses the fully themed `.welcome-logo`. `.welcome-icon` had no
 * rule anywhere in the committed cascade, so the warm-up state showed a bare
 * inline sparkle glyph instead of the accent badge. Scalar CSS/JS assertions
 * only -- no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/layout/main-content.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/app/init.js');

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

test('warm-up empty state emits the previously unruled welcome-icon', () => {
  assert.match(js, /class="welcome-screen"><div class="welcome-icon">/, 'warm-up state uses .welcome-icon');
  assert.match(js, /<i class="ph ph-sparkle"><\/i>/, 'badge holds the sparkle glyph');
});

test('welcome-icon gets a themed badge layout', () => {
  const rule = blockFor('.welcome-icon');
  assert.match(rule, /display:\s*grid\s*;/, 'glyph is centered in a badge');
  assert.match(rule, /place-items:\s*center\s*;/, 'glyph centers on both axes');
  assert.match(rule, /width:\s*var\(--space-12\)\s*;/, 'token-backed width');
  assert.match(rule, /height:\s*var\(--space-12\)\s*;/, 'token-backed height');
  assert.match(rule, /border-radius:\s*var\(--radius-xl\)\s*;/, 'token-backed radius');
  assert.match(rule, /margin-bottom:\s*var\(--space-md\)\s*;/, 'token-backed spacing');
  assert.match(rule, /font-size:\s*var\(--text-2xl\)\s*;/, 'token-backed glyph size');
  assert.match(rule, /color:\s*var\(--accent-ink\)\s*;/, 'theme-aware accent ink');
  assert.match(rule, /rgb\(var\(--accent-rgb\)/, 'themed accent wash');
});

test('welcome icon rule introduces no hard-coded colours', () => {
  assert.doesNotMatch(blockFor('.welcome-icon'), /#[0-9a-fA-F]{3,8}\b/, 'badge stays theme-aware');
});
