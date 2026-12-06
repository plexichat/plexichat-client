/**
 * Legacy .spinner / .loading-block CSS guard.
 *
 * app.html and renderSpinner()/renderLoadingBlock() (src/js/features/utils.js)
 * emit these classes, but no stylesheet in the committed tree declared them:
 * the spinner was an empty zero-size box and the block had no layout. Scalar
 * CSS/markup text assertions only -- no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/utilities/animations.css').replace(/\/\*[\s\S]*?\*\//g, '');
const html = read('../../src/app.html');
const js = read('../../src/js/features/utils.js');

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

test('legacy spinner classes are emitted in committed markup and JS', () => {
  assert.ok(html.includes('class="spinner"'), 'app.html export progress emits the spinner');
  assert.ok(js.includes('class="spinner spinner-${size}"'), 'renderSpinner emits base + size class');
  assert.ok(js.includes('class="loading-block"'), 'renderLoadingBlock emits the wrapper');
});

test('legacy spinner is a fixed-size themed ring', () => {
  const rule = blockFor('.spinner');
  assert.match(rule, /display:\s*inline-block\s*;/);
  assert.match(rule, /width:\s*28px\s*;/);
  assert.match(rule, /height:\s*28px\s*;/);
  assert.match(rule, /border-top-color:\s*var\(--pcx-loader-teal\)\s*;/);
  assert.match(rule, /border-right-color:\s*var\(--pcx-loader-purple\)\s*;/);
  assert.match(rule, /animation:\s*pcx-morph-spin[^;]*infinite\s*;/);
});

test('size modifiers scale the ring', () => {
  for (const [selector, px] of [['.spinner-xs', 14], ['.spinner-sm', 18], ['.spinner-lg', 40]]) {
    const rule = blockFor(selector);
    assert.match(rule, new RegExp(`width:\\s*${px}px\\s*;`), `${selector} width`);
    assert.match(rule, new RegExp(`height:\\s*${px}px\\s*;`), `${selector} height`);
  }
  assert.match(blockFor('.spinner-md'), /width:\s*28px\s*;/);
});

test('loading block is a centered themed column', () => {
  const rule = blockFor('.loading-block');
  assert.match(rule, /display:\s*flex\s*;/);
  assert.match(rule, /flex-direction:\s*column\s*;/);
  assert.match(rule, /align-items:\s*center\s*;/);
  assert.match(rule, /gap:\s*var\(--space-4\)\s*;/);
  assert.match(rule, /padding:\s*var\(--space-6\)\s*;/);
  assert.match(rule, /color:\s*var\(--text-secondary\)\s*;/);
});

test('legacy spinner rules introduce no hard-coded colours', () => {
  for (const selector of ['.spinner', '.spinner-sm', '.spinner-lg', '.loading-block']) {
    assert.doesNotMatch(blockFor(selector), /#[0-9a-fA-F]{3,8}\b|oklch\(/, selector);
  }
});
