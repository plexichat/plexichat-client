/**
 * Friends "show more" affordance guard.
 *
 * src/js/friends/index.js caps each friends section and appends a
 * `<button class="friend-section-show-more">` to reveal the rest. That class
 * had no rule anywhere in the committed cascade, and the base `button` reset
 * (src/css/base/reset.css) strips background and border, so the control
 * rendered as flat inherited text with no affordance. Scalar CSS/JS
 * assertions only -- no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/friends.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/friends/index.js');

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

test('friends section emits the previously unruled show-more button', () => {
  assert.match(js, /more\.className = ['"]friend-section-show-more['"]/, 'section appends .friend-section-show-more');
  assert.match(js, /more\.type = ['"]button['"]/, 'control is a real button');
});

test('friend-section-show-more gets a token-backed action look', () => {
  const rule = blockFor('.friend-section-show-more');
  assert.match(rule, /display:\s*inline-flex\s*;/, 'centered inline action');
  assert.match(rule, /align-items:\s*center\s*;/, 'centered on cross axis');
  assert.match(rule, /justify-content:\s*center\s*;/, 'centered on main axis');
  assert.match(rule, /margin-top:\s*var\(--space-sm\)\s*;/, 'token-backed spacing');
  assert.match(rule, /padding:\s*var\(--space-xs\)\s+var\(--space-md\)\s*;/, 'token-backed padding');
  assert.match(rule, /border-radius:\s*var\(--sq-sm\)\s*;/, 'token-backed radius');
  assert.match(rule, /color:\s*var\(--accent\)\s*;/, 'themed accent ink');
  assert.match(rule, /rgb\(var\(--accent-rgb\)/, 'themed accent wash');
  assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'token-backed type size');
  assert.match(rule, /font-weight:\s*var\(--weight-medium\)\s*;/, 'token-backed weight');
});

test('friend-section-show-more hover deepens themed accent wash', () => {
  const rule = blockFor('.friend-section-show-more:hover');
  assert.match(rule, /rgb\(var\(--accent-rgb\)/, 'hover stays theme-aware');
});

test('friend-section-show-more rule introduces no hard-coded colours', () => {
  assert.doesNotMatch(blockFor('.friend-section-show-more'), /#[0-9a-fA-F]{3,8}\b/, 'control stays theme-aware');
  assert.doesNotMatch(blockFor('.friend-section-show-more:hover'), /#[0-9a-fA-F]{3,8}\b/, 'hover stays theme-aware');
});
