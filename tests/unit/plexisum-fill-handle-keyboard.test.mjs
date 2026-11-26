/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): PlexiSum's fill
 * handle was a role="button" wired to `mousedown` drag only -- tabindex="-1",
 * no key handler and no keyboard fill command anywhere in the grid keydown
 * handler -- so keyboard/screen-reader users could not fill a series at all.
 * Scalar / attribute assertions only (pure helpers + committed-source checks);
 * no happy-dom DOM deep diff (see scripts/run-node-test.mjs for why that is
 * unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fillKeyActivates,
  fillTargetBelow,
  labelFillHandle,
} from '../../src/js/suite/apps/plexisum/workspace/fill-keyboard.js';

function src(rel) {
  return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

function mockHandle(initialAttrs = {}) {
  const attrs = { ...initialAttrs };
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = value; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
  };
}

test('fillKeyActivates accepts button keys and ignores the rest', () => {
  assert.equal(fillKeyActivates('Enter'), true);
  assert.equal(fillKeyActivates(' '), true);
  assert.equal(fillKeyActivates('Spacebar'), true);
  assert.equal(fillKeyActivates('ArrowDown'), false);
  assert.equal(fillKeyActivates('Tab'), false);
  assert.equal(fillKeyActivates(undefined), false);
});

test('fillTargetBelow targets the row immediately below the source range', () => {
  assert.deepEqual(fillTargetBelow({ r0: 1, r1: 3, c0: 0, c1: 2, values: [] }), { row: 4, column: 2 });
  assert.deepEqual(fillTargetBelow({ r0: 0, r1: 0, c0: 5, c1: 5, values: [] }), { row: 1, column: 5 });
});

test('fillTargetBelow is defensive about missing/invalid sources', () => {
  assert.equal(fillTargetBelow(null), null);
  assert.equal(fillTargetBelow(undefined), null);
  assert.equal(fillTargetBelow({ r1: 'x', c1: 2 }), null);
  assert.equal(fillTargetBelow({ r1: 2 }), null);
});

test('labelFillHandle adds a tab stop, role, name and hint without stomping existing attributes', () => {
  const handle = mockHandle();
  const attrs = labelFillHandle(handle, { label: 'Drag to fill a series' });
  assert.equal(attrs.tabindex, '0');
  assert.equal(handle.attrs.role, 'button');
  assert.equal(handle.attrs.tabindex, '0');
  assert.match(handle.attrs['aria-label'], /Drag to fill a series/);
  assert.match(handle.attrs['aria-label'], /Enter or Space/);
  assert.match(handle.attrs.title, /Enter \/ Space/);

  const existing = mockHandle({ title: 'Keep me' });
  labelFillHandle(existing, { label: 'Fill' });
  assert.equal(existing.attrs.title, 'Keep me');
  assert.equal(existing.attrs.tabindex, '0');
});

test('labelFillHandle tolerates a missing element', () => {
  assert.equal(labelFillHandle(null).tabindex, '0');
  assert.equal(labelFillHandle(undefined, { label: 'Fill' })['aria-label'].includes('Enter or Space'), true);
});

test('the grid wires keyboard fill onto the handle alongside the pointer drag', () => {
  const code = src('src/js/suite/apps/plexisum/workspace/grid.js');
  assert.equal(code.includes("from './fill-keyboard.js'"), true, 'imports the shared helper');
  assert.equal((code.match(/labelFillHandle\(handle,/g) || []).length === 1, true, 'handle is labelled with a tab stop');
  assert.equal(code.includes("handle.setAttribute('tabindex', '-1')"), false, 'handle no longer removed from tab order');
  assert.equal((code.match(/function buildFillSource\(\)/g) || []).length === 1, true, 'shared source builder extracted');
  assert.equal((code.match(/buildFillSource\(\)/g) || []).length >= 3, true, 'both paths build the same source');
  assert.equal(code.includes('fillKeyActivates(keyEvent.key)'), true, 'activation keys mapped');
  assert.equal(code.includes('fillTargetBelow(source)'), true, 'keyboard target derived');
  assert.equal((code.match(/applyFill\(source, target\);/g) || []).length === 1, true, 'keyboard path writes fill state');
  assert.equal(code.includes('fillHandleEl()?.focus?.()'), true, 'focus restored after re-render');
  assert.equal(code.includes('event.target === fillHandleEl()) beginFillDrag(event)'), true, 'pointer path kept');
});
