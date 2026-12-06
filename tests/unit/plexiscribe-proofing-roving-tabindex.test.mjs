// UX-112 regression: the docked proofing panel rebuilt one focusable span per
// misspelling (N tab stops), and stepping through occurrences moved the
// `current` class without re-deriving the tab stop. Pure-stub scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  proofingTabStop,
  applyProofingRovingTabindex,
} from '../../src/js/plexiscribe/proofing-roving-tabindex.js';

const spans = (n) => Array.from({ length: n }, () => ({ tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, s) => n + (s.tabIndex === 0 ? 1 : 0), 0);

test('proofingTabStop derives the sole tab stop from the active index', () => {
  assert.equal(proofingTabStop(4, 2), 2);
  assert.equal(proofingTabStop(4, -1), 0, 'nothing active yet -> first occurrence');
  assert.equal(proofingTabStop(4, 9), 0, 'out-of-range index -> first occurrence');
  assert.equal(proofingTabStop(0, 0), -1, 'empty group has no tab stop');
});

test('render gives exactly one tab stop from the active flag', () => {
  const list = spans(5);
  const target = applyProofingRovingTabindex(list, 3);
  assert.equal(target, 3);
  assert.equal(tabStops(list), 1);
  assert.equal(list[3].tabIndex, 0);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[4].tabIndex, -1);
});

test('re-derive keeps exactly one tab stop when the active occurrence changes', () => {
  const list = spans(4);
  assert.equal(applyProofingRovingTabindex(list, 0), 0);
  assert.equal(tabStops(list), 1);
  applyProofingRovingTabindex(list, 2);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
  applyProofingRovingTabindex(list, -1);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
});

test('empty rebuild leaves no tab stop on any span', () => {
  const list = [];
  assert.equal(applyProofingRovingTabindex(list, 0), -1);
  assert.equal(tabStops(list), 0);
});

test('proofing panel wires the helper into both render and setCurrent', () => {
  const code = readFileSync(
    new URL('../../src/js/plexiscribe/proofing-panel.js', import.meta.url), 'utf8');
  assert.equal(code.includes(
    "import { applyProofingRovingTabindex } from './proofing-roving-tabindex.js';"), true);
  // One call after scan() rebuilds the spans, one inside setCurrent().
  assert.equal(code.split('applyProofingRovingTabindex(issueSpans.map(').length - 1, 2);
  assert.equal(code.includes('span.tabIndex = 0;'), false,
    'no longer one tab stop per misspelling span');
});
