/**
 * Live-status fade uses the shared motion token - scalar CSS-text assertions.
 *
 * .artifact-editor-live faded with a hard-coded `opacity 0.2s ease`, an exact
 * duplicate of the `--transition` design token. The committed CSS now uses
 * `var(--transition)` so the fade follows the shared motion system. Timing is
 * unchanged (0.2s ease), and the global reduced-motion clamp in reset.css is
 * left intact. Plain source text only - no happy-dom, no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/features/artifact-editor.css').replace(/\/\*[\s\S]*?\*\//g, '');
const vars = read('../../src/css/base/variables.css');
const reset = read('../../src/css/base/reset.css');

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

test('live-status fade is token-backed, no duplicate literal', () => {
  const rule = blockFor('.artifact-editor-live');
  assert.match(rule, /transition:\s*opacity\s+var\(--transition\)\s*;/,
    'fade uses var(--transition)');
  assert.doesNotMatch(rule, /\b0\.2s\s+ease\b/, 'no hard-coded duration/easing duplicate');
});

test('token preserves the original 0.2s ease timing', () => {
  assert.match(vars, /--transition:\s*0\.2s\s+ease\s*;/, '--transition equals original literal');
});

test('global reduced-motion guard remains intact', () => {
  assert.match(reset, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'guard present');
  assert.match(reset, /transition-duration:\s*0\.01ms\s*!important/, 'clamp present');
});

test('surrounding live-status states are untouched', () => {
  assert.match(css, /\.artifact-editor-live\.active\s*\{/, 'active state still present');
  assert.match(blockFor('.artifact-editor-live'), /opacity:\s*0\s*;/, 'initial opacity preserved');
});
