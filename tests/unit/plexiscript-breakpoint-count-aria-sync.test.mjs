// Accessibility regression (WCAG 4.1.2 / 4.1.3): the PlexiScript debugger's
// retained ".breakpoint-chip" counter (N breakpoints) was painted with a bare
// textContent assignment -- no role, no accessible name, no live region. Since
// the chip is reused across breakpoint toggles, a name painted only at creation
// would go stale; the sync helper rewrites the visible text and its name
// together on every update path. Scalar/attribute assertions only: no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normalizeBreakpointCount,
  breakpointCountLabel,
  syncBreakpointCount,
} from '../../src/js/plexiscript/breakpoint-count-aria.js';

const PANEL_SRC = new URL('../../src/js/plexiscript/debug-panel.js', import.meta.url);

function stubChip() {
  const attrs = Object.create(null);
  return {
    textContent: '',
    attrs,
    setAttribute(name, value) { attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
    },
  };
}

test('breakpoint count normalizes untrusted values', () => {
  assert.equal(normalizeBreakpointCount(3), 3);
  assert.equal(normalizeBreakpointCount('2'), 2);
  assert.equal(normalizeBreakpointCount(-1), 0);
  assert.equal(normalizeBreakpointCount('nope'), 0);
  assert.equal(normalizeBreakpointCount(2.9), 2);
});

test('accessible name mirrors the painted breakpoint count', () => {
  assert.equal(breakpointCountLabel(0), '0 breakpoints');
  assert.equal(breakpointCountLabel(1), '1 breakpoint');
  assert.equal(breakpointCountLabel(2), '2 breakpoints');
  assert.equal(breakpointCountLabel('3'), '3 breakpoints');
});

test('sync paints text, name and status semantics together', () => {
  const chip = stubChip();
  assert.equal(syncBreakpointCount(chip, 4), true);
  assert.equal(chip.textContent, '4 breakpoints');
  assert.equal(chip.getAttribute('aria-label'), '4 breakpoints');
  assert.equal(chip.getAttribute('role'), 'status');
  assert.equal(chip.getAttribute('aria-live'), 'polite');
  assert.equal(syncBreakpointCount(null, 4), false);
});

test('every breakpoint update path routes through the sync helper', () => {
  const src = readFileSync(PANEL_SRC, 'utf8');
  assert.match(src, /import \{ syncBreakpointCount \} from ['"]\.\/breakpoint-count-aria\.js['"]/);
  const start = src.indexOf('function renderBreakpointMarks()');
  assert.ok(start >= 0, 'renderBreakpointMarks must exist');
  const end = src.indexOf('function runDebug()', start);
  assert.ok(end > start, 'renderBreakpointMarks body must be bounded');
  const body = src.slice(start, end);
  assert.match(body, /syncBreakpointCount\(chip, state\.breakpoints\.length\)/);
  assert.doesNotMatch(body, /chip\.textContent\s*=/, 'no path paints text without syncing the name');
});
