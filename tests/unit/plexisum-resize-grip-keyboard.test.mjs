/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): PlexiSum's
 * column/row resize grips were pointer-only separators. They had no tab stop,
 * no value attributes and no key handler, so keyboard and screen-reader users
 * could not resize a column or row at all. Scalar assertions only -- pure
 * helpers, mock attribute targets and source checks; no happy-dom DOM diff
 * (see scripts/run-node-test.mjs for why that is unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  resizeSizeFromKey,
  labelResizeGrip,
  RESIZE_KEY_STEP,
} from '../../src/js/suite/apps/plexisum/workspace/resize-keyboard.js';

function src(rel) {
  return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

function mockElement(initialAttrs = {}) {
  const attrs = { ...initialAttrs };
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = value; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
  };
}

test('resizeSizeFromKey grows and shrinks by one bounded step per arrow', () => {
  assert.equal(resizeSizeFromKey('ArrowRight', 100, 24, 600), 100 + RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowDown', 100, 24, 600), 100 + RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowLeft', 100, 24, 600), 100 - RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowUp', 100, 24, 600), 100 - RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowRight', 598, 24, 600), 600);
  assert.equal(resizeSizeFromKey('ArrowLeft', 26, 24, 600), 24);
});

test('resizeSizeFromKey jumps to bounds on Home/End and ignores other keys', () => {
  assert.equal(resizeSizeFromKey('Home', 100, 24, 600), 24);
  assert.equal(resizeSizeFromKey('End', 100, 24, 600), 600);
  assert.equal(resizeSizeFromKey('Tab', 100, 24, 600), null);
  assert.equal(resizeSizeFromKey('Delete', 100, 24, 600), null);
  assert.equal(resizeSizeFromKey('Enter', 100, 24, 600), null);
});

test('resizeSizeFromKey tolerates missing values and rejects invalid steps', () => {
  // A 0..0 bound clamps any step to 0 rather than throwing or going loose.
  assert.equal(resizeSizeFromKey('ArrowRight', null, null, null), 0);
  assert.equal(resizeSizeFromKey('ArrowRight', 100, 24, 600, -5), 100 + RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowRight', 100, 24, 600, 0), 100 + RESIZE_KEY_STEP);
  assert.equal(resizeSizeFromKey('ArrowRight', 200, 24, 600, 12), 212);
});

test('labelResizeGrip adds a tab stop, value semantics and a hint without stomping existing attributes', () => {
  const fresh = mockElement();
  const applied = labelResizeGrip(fresh, { min: 24, max: 600, value: 96, label: 'Resize column A', orientation: 'vertical' });
  assert.equal(applied.tabindex, '0');
  assert.equal(fresh.attrs.tabindex, '0');
  assert.equal(fresh.attrs['aria-valuemin'], '24');
  assert.equal(fresh.attrs['aria-valuemax'], '600');
  assert.equal(fresh.attrs['aria-valuenow'], '96');
  assert.equal(fresh.attrs['aria-orientation'], 'vertical');
  assert.match(fresh.attrs.title, /arrow keys/i);

  const existing = mockElement({ 'aria-label': 'Resize row 1', title: 'Keep me' });
  labelResizeGrip(existing, { min: 16, max: 240, value: 24 });
  assert.equal(existing.attrs['aria-label'], 'Resize row 1');
  assert.equal(existing.attrs.title, 'Keep me');
  assert.equal(existing.attrs.tabindex, '0');
});

test('labelResizeGrip tolerates a missing element', () => {
  assert.equal(labelResizeGrip(null).tabindex, '0');
  assert.equal(labelResizeGrip(undefined, { value: 7 })['aria-valuenow'], '7');
});

test('the grid wires keyboard resizing onto both separator grips alongside the pointer path', () => {
  const code = src('src/js/suite/apps/plexisum/workspace/grid.js');
  assert.equal(code.includes("from './resize-keyboard.js'"), true, 'imports the shared helper');
  assert.equal((code.match(/labelResizeGrip\(grip,/g) || []).length === 2, true, 'both grips are labelled');
  assert.equal((code.match(/resizeSizeFromKey\(event\.key,/g) || []).length === 2, true, 'both grips have a key handler');
  assert.equal(/grip\.addEventListener\('mousedown'/.test(code), true, 'pointer path kept');
  assert.equal(/grip\.addEventListener\('keydown'/.test(code), true, 'keyboard path added');
});

test('keyboard resizing writes the same size state as the drag path', () => {
  const code = src('src/js/suite/apps/plexisum/workspace/grid.js');
  assert.equal(code.includes('function applyColumnWidth(column, width)'), true);
  assert.equal(code.includes('function applyRowHeight(row, height)'), true);
  assert.equal(code.includes('state.columnWidths.set(column, value);'), true);
  assert.equal(code.includes('state.rowHeights.set(row, value);'), true);
  assert.equal((code.match(/applyColumnWidth\(col, next\)/g) || []).length === 1, true, 'column key path');
  assert.equal((code.match(/applyRowHeight\(row, next\)/g) || []).length === 1, true, 'row key path');
  assert.equal(code.includes('const value = applyColumnWidth(column, latestWidth);'), true, 'column drag path');
  assert.equal(code.includes('const value = applyRowHeight(row, latestHeight);'), true, 'row drag path');
  assert.equal(code.includes("grip.setAttribute('aria-valuenow', String(next));"), true, 'value announced');
});
