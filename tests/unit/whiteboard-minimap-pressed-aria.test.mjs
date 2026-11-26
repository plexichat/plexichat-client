/**
 * Regression (WCAG 4.1.2): the whiteboard minimap toggle mirrored visibility
 * only into the visual `.active` class, leaving `aria-pressed` absent and
 * stale on every toggle. Scalar assertions only: mock setAttribute objects,
 * no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setMinimapPressed } from '../../src/js/whiteboard/minimap-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setMinimapPressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setMinimapPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setMinimapPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setMinimapPressed tolerates a missing button', () => {
  assert.equal(setMinimapPressed(null, true), 'true');
  assert.equal(setMinimapPressed(undefined, false), 'false');
});

test('both minimap toggle templates declare initial aria-pressed', () => {
  for (const name of ['lifecycle.js', 'open-close.js']) {
    const src = readFileSync(new URL('../../src/js/whiteboard/' + name, import.meta.url), 'utf8');
    const lines = src.split('\n').filter((line) =>
      line.includes('<button') && /-minimap-btn(-std)?/.test(line));
    assert.equal(lines.length, 1, name + ' expected one minimap toggle template');
    for (const line of lines) {
      assert.equal(/aria-pressed="true"/.test(line), true, name + ': ' + line);
      assert.equal(line.includes('class="whiteboard-tool-btn active"'), true, name + ': ' + line);
    }
  }
});

test('minimap visibility changes keep aria-pressed in sync for both templates', () => {
  const src = readFileSync(new URL('../../src/js/whiteboard/minimap-notes.js', import.meta.url), 'utf8');
  assert.equal(src.includes('setMinimapPressed(btn, state.minimapVisible);'), true);
  assert.equal(src.includes('setMinimapPressed(stdBtn, state.minimapVisible);'), true);
});
