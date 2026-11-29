/**
 * Narrow scalar guard for the server-icon squircle->circle hover morph.
 *
 * `.server-item` is a squircle at rest (`--sq-lg` + `--corner-smoothing`). Both
 * the rail (layout/sidebar.css) and the sole-layout topbar
 * (themes/next.css) set `border-radius: var(--radius-full)` on hover intending
 * a circle. But `corner-shape: squircle` stayed bound: with `corner-shape`
 * support (--corner-smoothing becomes the `squircle` keyword) a 50%-radius
 * squircle is a superellipse, not a circle, so the icon never actually morphed
 * into a circle. The fix resets `corner-shape: round` on hover while a busy
 * (aria-disabled) tile keeps its resting squircle.
 *
 * Static string/scalar assertions only -- stylesheets are read as text; no
 * DOM, no happy-dom, no parsed-object deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const sidebar = read('../../src/css/layout/sidebar.css').replace(/\/\*[\s\S]*?\*\//g, '');
const next = read('../../src/css/themes/next.css').replace(/\/\*[\s\S]*?\*\//g, '');
const vars = read('../../src/css/base/variables.css');

/** Declaration body of the first exact `selector { ... }` block in `css`. */
function blockFor(css, selector) {
  const marker = `${selector} {`;
  const start = css.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${selector}`);
  return css.slice(open + 1, close);
}

/** Declaration body of the block that follows a selector substring. */
function blockAfter(css, needle) {
  const at = css.indexOf(needle);
  assert.notEqual(at, -1, `missing selector: ${needle}`);
  const open = css.indexOf('{', at);
  assert.notEqual(open, -1, `no block after: ${needle}`);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('server icons are squircles at rest in both the rail and the topbar', () => {
  const rest = blockFor(sidebar, '.server-item');
  assert.match(rest, /border-radius:\s*var\(--sq-lg\)\s*;/, 'rail uses the squircle radius preset');
  assert.match(rest, /corner-shape:\s*var\(--corner-smoothing\)\s*;/, 'rail binds the squircle corner token');

  const nextRest = blockFor(next, 'body.theme-next .server-item');
  assert.match(nextRest, /border-radius:\s*var\(--sq\)\s*;/, 'topbar uses the squircle radius preset');
  assert.match(nextRest, /corner-shape:\s*var\(--corner-smoothing\)\s*;/, 'topbar binds the squircle corner token');
});

test('the rail hover morph resets corner-shape so the icon becomes a true circle', () => {
  const hover = blockFor(sidebar, '.server-item:hover');
  assert.match(hover, /border-radius:\s*var\(--radius-full\)\s*;/, 'radius morphs to the round token');
  assert.match(hover, /corner-shape:\s*round\s*;/, 'squircle must be reset for a true circle');
  assert.doesNotMatch(hover, /corner-shape:\s*var\(--corner-smoothing\)\s*;/,
    'the squircle token must not survive the hover morph');
  assert.doesNotMatch(hover, /border-radius:\s*\d+(?:\.\d+)?px\s*;/, 'no hard-coded radius');
  assert.match(hover, /transform:\s*scale\(1\.06\)\s*;/, 'hover lift untouched');
  assert.match(hover, /background:\s*var\(--surface-active\)\s*;/, 'hover surface untouched');
});

test('the radius morph is transitioned in both the rail and the topbar', () => {
  assert.match(blockFor(sidebar, '.server-item'), /transition:[^;]*border-radius/, 'rail transitions radius');
  assert.match(blockFor(next, 'body.theme-next .server-item'), /transition:[^;]*border-radius/, 'topbar transitions radius');
  assert.match(blockFor(next, 'body.theme-next .server-item:hover'), /border-radius:\s*var\(--radius-full\)\s*;/,
    'topbar hover still morphs to the round token');
  assert.doesNotMatch(blockFor(next, 'body.theme-next .server-item:hover'), /corner-shape:/,
    'topbar hover must not re-bind the squircle shape over the base reset');
});

test('busy tiles keep their resting squircle instead of the hover circle reset', () => {
  const disabled = blockAfter(sidebar, '.server-item[aria-disabled="true"],');
  assert.match(disabled, /border-radius:\s*var\(--sq-lg\)\s*;/, 'resting squircle radius survives');
  assert.match(disabled, /corner-shape:\s*var\(--corner-smoothing\)\s*;/, 'resting squircle corner survives');
  assert.match(disabled, /transform:\s*none\s*;/, 'no hover lift on a busy tile');
});

test('all referenced tokens and the corner-shape support guard exist', () => {
  for (const token of ['--sq-lg', '--sq', '--radius-full', '--corner-smoothing']) {
    assert.match(vars, new RegExp(`${token}\\s*:`), `${token} is a real token`);
  }
  assert.match(vars, /@supports\s*\(corner-shape:\s*squircle\)/,
    'squircle keyword support is why the hover reset is required');
});
