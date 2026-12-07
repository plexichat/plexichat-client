/**
 * WCAG 4.1.2 regression for the threads pane archived/active filter toggle.
 *
 * The "Show archived" / "Show active" button changed which thread list was
 * mounted, but mirrored its selection only into the reused element's dataset
 * and label. Screen readers got no pressed state and could not tell which
 * filter was active, and the value went stale on pane reopen. Scalar/attribute
 * assertions only: mock setAttribute objects and source strings -- no
 * happy-dom DOM deep-diff (see scripts/run-node-test.mjs).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setArchivedPressed } from '../../src/js/features/thread-archived-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setArchivedPressed writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setArchivedPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setArchivedPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setArchivedPressed tolerates a missing button', () => {
  assert.equal(setArchivedPressed(null, true), 'true');
  assert.equal(setArchivedPressed(undefined, false), 'false');
});

test('the toggle declares an initial aria-pressed at creation', () => {
  const src = readFileSync(new URL('../../src/js/features/thread.js', import.meta.url), 'utf8');
  const markup = src.split('\n').find((line) => line.includes('id="threads-archived-toggle"'));
  assert.ok(markup, 'toggle markup present');
  assert.ok(markup.includes('aria-pressed="false"'), 'active list starts unpressed');
});

test('every visual filter state change keeps aria-pressed in sync', () => {
  const src = readFileSync(new URL('../../src/js/features/thread.js', import.meta.url), 'utf8');
  assert.equal(src.includes("import { setArchivedPressed } from './thread-archived-aria.js';"), true, 'helper imported');
  assert.equal((src.match(/setArchivedPressed\(/g) || []).length, 3, 'three sync calls (2 click, 1 reopen)');
  assert.equal(src.includes("btn.textContent='Show archived'; setArchivedPressed(btn, false);"), true, 'back-to-active syncs false');
  assert.equal(src.includes("btn.textContent='Show active';\n            setArchivedPressed(btn, true);"), true, 'archived click syncs true');
  assert.equal(src.includes("archivedToggle.textContent='Show archived'; setArchivedPressed(archivedToggle, false);"), true, 'reopen syncs false');
});
