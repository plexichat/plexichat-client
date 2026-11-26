/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): PlexiSum's sheet
 * colour dot was a role="button" wired to `click` only -- no tab stop, no key
 * handler, and no colour action in either the sheet-actions or context menu.
 * Keyboard users could not change a sheet colour at all. Scalar / attribute
 * assertions only (pure helpers + committed-source checks); no happy-dom DOM
 * deep diff (see scripts/run-node-test.mjs for why that is unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  nextSheetColorIndex,
  sheetColorKeyActivates,
  labelSheetColorDot,
} from '../../src/js/suite/apps/plexisum/workspace/sheet-color-keyboard.js';

function src(rel) {
  return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

function mockDot(initialAttrs = {}) {
  const attrs = { ...initialAttrs };
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = value; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
  };
}

test('nextSheetColorIndex matches the click path wrap-around math', () => {
  assert.equal(nextSheetColorIndex(undefined, 5), 0);
  assert.equal(nextSheetColorIndex(-1, 5), 0);
  assert.equal(nextSheetColorIndex(0, 5), 1);
  assert.equal(nextSheetColorIndex(3, 5), 4);
  assert.equal(nextSheetColorIndex(4, 5), 0);
  assert.equal(nextSheetColorIndex(2, 1), 0);
});

test('nextSheetColorIndex is defensive about invalid palette sizes', () => {
  assert.equal(nextSheetColorIndex(2, 0), 0);
  assert.equal(nextSheetColorIndex(2, -3), 0);
  assert.equal(nextSheetColorIndex(2, null), 0);
  assert.equal(nextSheetColorIndex(null, 5), 0);
});

test('sheetColorKeyActivates accepts button keys and ignores the rest', () => {
  assert.equal(sheetColorKeyActivates('Enter'), true);
  assert.equal(sheetColorKeyActivates(' '), true);
  assert.equal(sheetColorKeyActivates('Spacebar'), true);
  assert.equal(sheetColorKeyActivates('ArrowDown'), false);
  assert.equal(sheetColorKeyActivates('Tab'), false);
  assert.equal(sheetColorKeyActivates(undefined), false);
});

test('labelSheetColorDot adds a tab stop, role, name and hint without stomping existing attributes', () => {
  const dot = mockDot();
  const attrs = labelSheetColorDot(dot, { label: 'Change colour of sheet Alpha', index: 1, count: 5 });
  assert.equal(attrs.tabindex, '0');
  assert.equal(dot.attrs.role, 'button');
  assert.equal(dot.attrs.tabindex, '0');
  assert.match(dot.attrs['aria-label'], /Change colour of sheet Alpha/);
  assert.match(dot.attrs['aria-label'], /colour 2 of 5/);
  assert.match(dot.attrs['aria-label'], /Enter or Space/);
  assert.match(dot.attrs.title, /Enter \/ Space/);

  const existing = mockDot({ title: 'Keep me' });
  labelSheetColorDot(existing, { label: 'Colour' });
  assert.equal(existing.attrs.title, 'Keep me');
  assert.equal(existing.attrs.tabindex, '0');
});

test('labelSheetColorDot tolerates a missing element', () => {
  assert.equal(labelSheetColorDot(null).tabindex, '0');
  assert.equal(labelSheetColorDot(undefined, { index: 2, count: 4 })['aria-label'].includes('colour 3 of 4'), true);
});

test('the grid wires keyboard colour cycling onto the dot alongside the pointer path', () => {
  const code = src('src/js/suite/apps/plexisum/workspace/grid.js');
  assert.equal(code.includes("from './sheet-color-keyboard.js'"), true, 'imports the shared helper');
  assert.equal((code.match(/labelSheetColorDot\(dot,/g) || []).length === 1, true, 'dot is labelled with a tab stop');
  assert.equal((code.match(/dot\.addEventListener\('click'/g) || []).length === 1, true, 'pointer path kept');
  assert.equal((code.match(/dot\.addEventListener\('keydown'/g) || []).length === 1, true, 'keyboard path added');
  assert.equal(code.includes('sheetColorKeyActivates(keyEvent.key)'), true, 'activation keys mapped');
  assert.equal((code.match(/cycleSheetColor\(sheet\)/g) || []).length >= 2, true, 'both paths write colour state');
  assert.equal(code.includes('nextSheetColorIndex(current, SHEET_COLORS.length)'), true, 'shared wrap math');
  assert.equal(code.includes("moved?.querySelector('.plexisum-sheet-color')?.focus?.()"), true, 'focus restored after re-render');
});
