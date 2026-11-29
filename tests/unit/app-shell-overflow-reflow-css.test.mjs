/**
 * WCAG 1.4.10 reflow guard for the application shell.
 *
 * `<body class="app-page">` is the app shell. `.app-page` used to declare
 * `overflow: hidden`, which propagates to the viewport (html's overflow is
 * `visible`), so at the 320px CSS width produced by 400% zoom any horizontally
 * overflowing chrome was clipped with no way to scroll to it. The rule is now
 * narrowed to hide only the vertical axis while allowing horizontal scrolling:
 * normal widths produce no scrollbar and lay out exactly as before, but a
 * zoomed user can reach content instead of losing it.
 *
 * Reads the stylesheet directly - string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const GRID_CSS = readFileSync(
  new URL('../../src/css/layout/grid.css', import.meta.url),
  'utf8',
);

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
  const plain = GRID_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const marker = `${selector} {`;
  const start = plain.indexOf(marker);
  assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
  const open = plain.indexOf('{', start);
  const close = plain.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
  return plain.slice(open + 1, close);
}

test('app shell keeps its normal column flex layout', () => {
  const block = blockFor('.app-page');
  assert.match(block, /display:\s*flex\b/, 'shell must stay a flex container');
  assert.match(block, /flex-direction:\s*column\b/, 'shell must stay a column');
  assert.match(block, /height:\s*100dvh\b/, 'shell must keep its viewport height');
});

test('app shell allows horizontal scrolling at zoom without changing normal layout', () => {
  const block = blockFor('.app-page');

  // The two longhands and the two-value shorthand `overflow: auto hidden`
  // (x first, y second) are exactly equivalent. Accept either form, but only
  // with x=auto and y=hidden -- no single-value `overflow: hidden`, no
  // reversed shorthand, no extra component.
  const hasLonghands =
    /overflow-x:\s*auto\b/.test(block) && /overflow-y:\s*hidden\b/.test(block);
  const hasShorthand = /\boverflow:\s*auto\s+hidden\s*;/.test(block);
  assert.ok(
    hasLonghands || hasShorthand,
    'the shell must allow horizontal scrolling (x=auto) and clip only vertical overflow (y=hidden)',
  );
  assert.doesNotMatch(
    block,
    /\boverflow:\s*hidden\b/,
    'a shorthand overflow:hidden would reintroduce unreachable horizontal clipping',
  );
});
