/**
 * Thread panels on narrow widths.
 *
 * `.threads-pane` / `.thread-drawer` are `position: fixed` overlays appended to
 * `.app-container`, so they sit outside `.main-content`'s mobile bottom-nav
 * padding. The mobile bottom nav paints above them (`--z-nav` 400 >
 * `--z-sidebar` 300), which left the reply form and the thread action bar
 * covered on phones. The fix reserves the same nav + safe-area space the shell
 * already reserves for `.main-content`, and drops it again while the keyboard
 * is open (mobile.js hides the nav then). Scalar CSS text assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(read('../../src/css/features/channels.css'));
const variables = read('../../src/css/base/variables.css');

/** Declaration block of the rule whose selector text starts with `needle`. */
function blockStartingWith(needle) {
  const start = css.indexOf(needle);
  assert.notEqual(start, -1, `missing CSS rule starting with: ${needle}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  assert.notEqual(close, -1, `unbalanced CSS block: ${needle}`);
  return css.slice(open + 1, close);
}

test('mobile thread panels clear the bottom nav and safe areas', () => {
  const rule = blockStartingWith('body.mobile-layout .threads-pane,');
  assert.match(rule, /padding-top:\s*var\(--safe-area-top\)\s*;/, 'header clears the top inset');
  assert.match(
    rule,
    /padding-bottom:\s*calc\(var\(--mobile-nav-height\)\s*\+\s*var\(--safe-area-bottom\)\)\s*;/,
    'reply form and action bar clear the bottom nav',
  );
  // Both panels are covered, not just the first selector.
  assert.match(
    css,
    /body\.mobile-layout \.threads-pane,\s*body\.mobile-layout \.thread-drawer\s*\{/,
    'the reservation applies to both panels',
  );
});

test('keyboard-open state drops the hidden nav reservation', () => {
  const rule = blockStartingWith('body.mobile-layout.keyboard-visible .threads-pane,');
  assert.match(rule, /padding-bottom:\s*0\s*;/, 'nav is hidden, so its space is reclaimed');
});

test('the reservation references existing design tokens', () => {
  for (const token of ['--safe-area-top', '--safe-area-bottom', '--mobile-nav-height']) {
    assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
  }
});

test('narrow-width panel rules use no hard-coded colours', () => {
  const noHex = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;
  for (const needle of [
    'body.mobile-layout .threads-pane,',
    'body.mobile-layout.keyboard-visible .threads-pane,',
  ]) {
    assert.doesNotMatch(blockStartingWith(needle), noHex, needle);
  }
});
