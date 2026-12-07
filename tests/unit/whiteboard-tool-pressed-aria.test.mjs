/**
 * Regression (WCAG 4.1.2): the whiteboard tool picker (Pen / Select /
 * Connector / Frame) mirrored the selected tool only into the visual `.active`
 * class, leaving `aria-pressed` absent and stale on every selection change.
 * Scalar assertions only: mock setAttribute objects, no happy-dom DOM diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setToolPressed } from '../../src/js/whiteboard/tool-aria.js';

function mockButton() {
  const attrs = {};
  return { attrs, setAttribute(name, value) { attrs[name] = value; } };
}

test('setToolPressed returns and writes the exact ARIA string', () => {
  const b = mockButton();
  assert.equal(setToolPressed(b, true), 'true');
  assert.equal(b.attrs['aria-pressed'], 'true');
  assert.equal(setToolPressed(b, false), 'false');
  assert.equal(b.attrs['aria-pressed'], 'false');
});

test('setToolPressed tolerates a missing button', () => {
  assert.equal(setToolPressed(null, true), 'true');
  assert.equal(setToolPressed(undefined, false), 'false');
});

test('both whiteboard tool-picker templates declare initial aria-pressed', () => {
  for (const name of ['lifecycle.js', 'open-close.js']) {
    const src = readFileSync(new URL('../../src/js/whiteboard/' + name, import.meta.url), 'utf8');
    const lines = src.split('\n').filter((line) =>
      line.includes('whiteboard-tool-btn') && /-tool-(pen|select|connector|frame)/.test(line));
    assert.equal(lines.length, 4, name + ' expected four tool-picker buttons');
    for (const line of lines) {
      assert.equal(/aria-pressed="(true|false)"/.test(line), true, name + ': ' + line);
    }
    const pen = lines.find((line) => line.includes('-tool-pen'));
    assert.equal(pen.includes('class="whiteboard-tool-btn active"'), true, name + ' pen visual state');
    assert.equal(pen.includes('aria-pressed="true"'), true, name + ' pen pressed state');
  }
});

test('every visual tool state change keeps aria-pressed in sync', () => {
  const tools = readFileSync(new URL('../../src/js/whiteboard/tools.js', import.meta.url), 'utf8');
  assert.equal(tools.includes('setToolPressed(btn, state.tool === tool.id);'), true);
});
