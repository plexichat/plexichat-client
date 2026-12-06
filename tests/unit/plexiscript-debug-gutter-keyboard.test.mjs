// A11y regression: the PlexiScript debug-workbench breakpoint gutter was a
// clickable <div> overlay with only a click handler. Its per-line rows had no
// tab stop, button role or key handler, so keyboard/screen-reader users could
// not set or clear breakpoints. Rows are now labelled button tab stops;
// Enter/Space call the same toggleLine() state writer as a pointer click, and
// focus is restored to the same line after the toggle repaints the gutter.
// Scalar assertions only - no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  breakpointGutterKeyActivates,
  labelBreakpointGutterLine,
  restoreBreakpointGutterFocus,
} from '../../src/js/plexiscript/debug-workbench.js';

const SRC = new URL('../../src/js/plexiscript/debug-workbench.js', import.meta.url);
function src() { return readFileSync(SRC, 'utf8'); }

test('gutter rows expose labelled button tab stops', () => {
  const attrs = labelBreakpointGutterLine({ setAttribute() {} }, 7, true);
  assert.equal(attrs.role, 'button');
  assert.equal(attrs.tabindex, '0');
  assert.equal(attrs['aria-label'], 'Toggle breakpoint on line 7');
  assert.equal(attrs['aria-pressed'], 'true');
  assert.equal(labelBreakpointGutterLine({ setAttribute() {} }, 7, false)['aria-pressed'], 'false');
});

test('Enter and Space are the gutter activation keys', () => {
  assert.equal(breakpointGutterKeyActivates('Enter'), true);
  assert.equal(breakpointGutterKeyActivates(' '), true);
  assert.equal(breakpointGutterKeyActivates('Spacebar'), true);
  assert.equal(breakpointGutterKeyActivates('ArrowDown'), false);
  assert.equal(breakpointGutterKeyActivates('Escape'), false);
});

test('focus returns to the same gutter line after a repaint', () => {
  let focused = null;
  const cell = { focus() { focused = this; } };
  const gutter = { querySelector(sel) { return sel === '.plexiscript-debug-gutter-line[data-line="7"]' ? cell : null; } };
  assert.equal(restoreBreakpointGutterFocus(gutter, 7), cell);
  assert.equal(focused, cell);
  assert.equal(restoreBreakpointGutterFocus(gutter, 8), null);
  assert.equal(restoreBreakpointGutterFocus(null, 7), null);
  assert.equal(restoreBreakpointGutterFocus(gutter, null), null);
});

test('gutter key and pointer paths share the toggleLine state writer', () => {
  const s = src();
  const start = s.indexOf('function renderGutter()');
  assert.ok(start >= 0, 'renderGutter present');
  const end = s.indexOf('function renderStepControls()', start);
  assert.ok(end > start, 'renderGutter bounded');
  const block = s.slice(start, end);
  assert.ok(block.includes("cell.className = 'plexiscript-debug-gutter-line'"), 'row markup preserved');
  assert.ok(block.includes('labelBreakpointGutterLine(cell, row.line, row.breakpoint)'), 'row labelled as button tab stop');
  assert.ok(block.includes("cell.addEventListener('keydown', function (event) {"), 'keydown handled per row');
  assert.ok(block.includes('if (!breakpointGutterKeyActivates(event.key)) return;'), 'same activation predicate');
  assert.ok(block.includes('event.preventDefault();'), 'Space scroll suppressed');
  assert.ok(block.includes('toggleLine(row.line);'), 'key path writes same state as pointer');
  assert.ok(block.includes("document.activeElement.getAttribute('data-line')"), 'focused line captured before repaint');
  assert.ok(block.includes('restoreBreakpointGutterFocus(gutterEl, focusedLine)'), 'focus restored after repaint');
  assert.ok(s.includes('toggleLine(lineFromGutterOffset(offsetY, 20, 8));'), 'pointer path still resolves line from click offset');
});
