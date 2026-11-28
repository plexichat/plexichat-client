/**
 * UI-154: `.sidebar-toggle-btn svg` in layout/sidebar.css hard-coded
 * `transition: transform 0.3s ease;`, an exact duplicate of the
 * `--transition-slow: 0.3s ease` motion token in base/variables.css. The
 * committed CSS now binds to `var(--transition-slow)`. Computed timing is
 * unchanged, and the global reduced-motion clamp in base/reset.css is intact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const CSS = fs.readFileSync(
  new URL('../../src/css/layout/sidebar.css', import.meta.url), 'utf8');
const TOKENS = fs.readFileSync(
  new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const RESET = fs.readFileSync(
  new URL('../../src/css/base/reset.css', import.meta.url), 'utf8');

function ruleBody(css, selector) {
  const at = css.indexOf(selector + ' {');
  assert.ok(at !== -1, `${selector} rule must exist`);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  assert.ok(close !== -1, `${selector} rule must close`);
  return css.slice(open + 1, close);
}

const BODY = ruleBody(CSS, '.sidebar-toggle-btn svg');

test('the audited literal duplicated --transition-slow (non-vacuity)', () => {
  assert.match(TOKENS, /--transition-slow:\s*0\.3s\s+ease\s*;/,
    '--transition-slow must be exactly 0.3s ease');
  assert.doesNotMatch(BODY, /transition:\s*transform\s+0\.3s\s+ease\s*;/,
    'the hard-coded transform 0.3s ease literal must be gone');
});

test('.sidebar-toggle-btn svg binds its transform tween to --transition-slow', () => {
  assert.match(BODY, /transition:\s*transform\s+var\(--transition-slow\)\s*;/,
    'transform tween uses var(--transition-slow)');
});

test('token preserves the original 0.3s ease timing', () => {
  const m = /--transition-slow:\s*([\d.]+)s\s+(ease)\s*;/.exec(TOKENS);
  assert.ok(m, '--transition-slow resolves to seconds + ease');
  assert.equal(m[1], '0.3');
  assert.equal(m[2], 'ease');
});

test('global reduced-motion clamp is preserved', () => {
  assert.match(RESET, /prefers-reduced-motion/,
    'reduced-motion media guard exists');
  assert.match(RESET, /transition-duration:\s*0\.01ms\s*!important/,
    'transitions are cancelled under reduced motion');
});
