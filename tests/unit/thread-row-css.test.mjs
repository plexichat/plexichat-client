/**
 * Thread list row styling guard.
 *
 * src/js/features/thread.js renders each thread as
 * `<div class="thread-row">` with `.thread-row-main`, `.thread-name`,
 * `.thread-meta` and `.thread-chevron` children. None of those classes had a
 * CSS rule anywhere in the committed cascade, so rows rendered as bare block
 * boxes: the name and status/count ran together and a role="button" row had
 * no hover/focus affordance. Scalar CSS/JS assertions only -- no DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/channels.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/features/thread.js');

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

const threadsSection = () => css.slice(css.indexOf('.thread-row {'));

test('thread rows emit the previously unruled classes', () => {
  assert.match(js, /<div class="thread-row" data-thread-id=/, 'rows carry .thread-row');
  assert.match(js, /<div class="thread-row-main">/, 'row has a main column');
  assert.match(js, /<span class="thread-name">/, 'row has a name');
  assert.match(js, /<span class="thread-meta">/, 'row has status/count meta');
  assert.match(js, /<span class="thread-chevron">/, 'row has a chevron');
});

test('thread rows get a themed interactive layout', () => {
  const rule = blockFor('.thread-row');
  assert.match(rule, /display:\s*flex\s*;/, 'name/meta/chevron share a row');
  assert.match(rule, /align-items:\s*center\s*;/, 'vertical centering');
  assert.match(rule, /justify-content:\s*space-between\s*;/, 'chevron sits at the far edge');
  assert.match(rule, /gap:\s*var\(--space-sm\)\s*;/, 'token-backed gap');
  assert.match(rule, /padding:\s*var\(--space-sm\)\s+var\(--space-md\)\s*;/, 'token-backed padding');
  assert.match(rule, /border-radius:\s*var\(--radius-md\)\s*;/, 'token-backed radius');
  assert.match(rule, /color:\s*var\(--text-primary\)\s*;/, 'themed row ink');
  assert.match(rule, /cursor:\s*pointer\s*;/, 'rows are clickable');
  assert.match(rule, /transition:\s*background-color\s+var\(--transition-fast\)\s*;/, 'token-backed transition');
});

test('thread rows expose hover and focus affordances', () => {
  assert.match(
    css,
    /\.thread-row:hover\s*,\s*\.thread-row:focus-visible\s*\{[\s\S]*?background:\s*var\(--surface-hover\)\s*;/,
    'hover/focus uses themed surface ink',
  );
  assert.match(blockFor('.thread-row-main'), /flex-direction:\s*column\s*;/, 'name above meta');
  assert.match(blockFor('.thread-row-main'), /min-width:\s*0\s*;/, 'allows ellipsis to shrink');
  assert.match(blockFor('.thread-name'), /text-overflow:\s*ellipsis\s*;/, 'long names truncate');
  assert.match(blockFor('.thread-meta'), /color:\s*var\(--text-muted\)\s*;/, 'muted meta');
  assert.match(blockFor('.thread-chevron'), /color:\s*var\(--text-muted\)\s*;/, 'muted chevron');
});

test('thread row rule introduces no hard-coded colours', () => {
  assert.doesNotMatch(threadsSection(), /#[0-9a-fA-F]{3,8}\b/, 'row styles stay theme-aware');
});
