/**
 * Regression (WCAG 4.1.2): the PlexiScript "Split editor" toolbar toggle
 * mirrored its on/off state only into the visual `.active` class. Unlike its
 * Line Numbers / Word Wrap / Minimap siblings, its template omitted
 * `aria-pressed` and neither split-view state path wrote the announced state,
 * so assistive tech saw a static button and stale state after every toggle.
 * Scalar/attribute assertions only: mock setAttribute objects and source-text
 * checks, no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTogglePressed } from '../../src/js/plexiscript/toggle-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setTogglePressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setTogglePressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setTogglePressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
  assert.equal(setTogglePressed(null, true), 'true');
  assert.equal(setTogglePressed(undefined, false), 'false');
});

test('split-editor button declares an initial aria-pressed', () => {
  const src = readFileSync(new URL('../../src/js/plexiscript/toolbar.js', import.meta.url), 'utf8');
  const lines = src.split('\n').filter((line) => line.includes('-split-view" title="Split editor"'));
  assert.equal(lines.length, 1, 'expected one split-view toolbar button template');
  assert.equal(lines[0].includes('aria-label="Split editor" aria-pressed="false"'), true, lines[0]);
});

test('both split-view toggle paths keep aria-pressed in sync', () => {
  const legacy = readFileSync(new URL('../../src/js/plexiscript/split-view.js', import.meta.url), 'utf8');
  assert.equal(legacy.includes("btn.classList.toggle('active', !!state.splitView);"), true,
    'visual active marker is preserved');
  for (const needle of [
    'setTogglePressed(btn, !!state.splitView);',
    'setTogglePressed(btn, false);',
  ]) {
    assert.equal(legacy.includes(needle), true, needle);
  }
  const ui = readFileSync(new URL('../../src/js/plexiscript/split-view-ui.js', import.meta.url), 'utf8');
  assert.equal(ui.includes("btn.classList.toggle('active', isSplit());"), true,
    'visual active marker is preserved in the modular UI');
  assert.equal(ui.includes('setTogglePressed(btn, isSplit());'), true);
});
