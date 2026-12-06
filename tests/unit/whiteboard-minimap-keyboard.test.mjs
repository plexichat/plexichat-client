/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): the whiteboard
 * minimap canvas was a pointer-only viewport navigator. It had no tab stop,
 * no accessible name and no key handler, so keyboard and screen-reader users
 * could not pan the board from it at all. Scalar assertions only -- pure
 * geometry helpers and mock attribute targets, no happy-dom DOM construction
 * or deep-diff (see scripts/run-node-test.mjs for why that is unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  minimapPanFromKey,
  labelMinimap,
  MINIMAP_KEY_STEP,
} from '../../src/js/whiteboard/minimap-keyboard.js';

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

test('minimapPanFromKey pans one step toward each arrow and recenters on Home', () => {
  const pan = { panX: 10, panY: -20 };
  assert.deepEqual(minimapPanFromKey(pan, 'ArrowRight'), { panX: 10 - MINIMAP_KEY_STEP, panY: -20 });
  assert.deepEqual(minimapPanFromKey(pan, 'ArrowLeft'), { panX: 10 + MINIMAP_KEY_STEP, panY: -20 });
  assert.deepEqual(minimapPanFromKey(pan, 'ArrowDown'), { panX: 10, panY: -20 - MINIMAP_KEY_STEP });
  assert.deepEqual(minimapPanFromKey(pan, 'ArrowUp'), { panX: 10, panY: -20 + MINIMAP_KEY_STEP });
  assert.deepEqual(minimapPanFromKey(pan, 'Home'), { panX: 0, panY: 0 });
});

test('minimapPanFromKey ignores unrelated keys and tolerates a missing pan', () => {
  assert.equal(minimapPanFromKey({ panX: 0, panY: 0 }, 'Tab'), null);
  assert.equal(minimapPanFromKey({ panX: 0, panY: 0 }, 'Delete'), null);
  assert.deepEqual(minimapPanFromKey(null, 'ArrowRight'), { panX: -MINIMAP_KEY_STEP, panY: 0 });
});

test('minimapPanFromKey honors an explicit step and rejects invalid steps', () => {
  assert.deepEqual(minimapPanFromKey({ panX: 5, panY: 5 }, 'ArrowRight', 7), { panX: -2, panY: 5 });
  assert.deepEqual(minimapPanFromKey({ panX: 5, panY: 5 }, 'ArrowRight', -3), { panX: 5, panY: 5 });
});

test('labelMinimap adds a tab stop and an accessible name without stomping existing attributes', () => {
  const fresh = mockElement();
  const applied = labelMinimap(fresh);
  assert.equal(applied.tabindex, '0');
  assert.equal(fresh.attrs.tabindex, '0');
  assert.match(fresh.attrs['aria-label'], /arrow keys/i);
  assert.match(fresh.attrs['aria-label'], /Home/i);

  const existing = mockElement({ 'aria-label': 'Board overview' });
  labelMinimap(existing);
  assert.equal(existing.attrs['aria-label'], 'Board overview');
  assert.equal(existing.attrs.tabindex, '0');
});

test('labelMinimap tolerates a missing element', () => {
  assert.equal(labelMinimap(null).tabindex, '0');
  assert.equal(labelMinimap(undefined)['aria-label'].length > 0, true);
});

test('both minimap builders call wireMinimapKeyboard alongside the pointer path', () => {
  for (const name of ['lifecycle.js', 'open-close.js']) {
    const code = src('src/js/whiteboard/' + name);
    assert.equal(/\.addEventListener\("pointerdown"/.test(code), true, name + ' keeps the pointer path');
    assert.equal(/wireMinimapKeyboard\(\);/.test(code), true, name + ' wires the keyboard path');
  }
});

test('the shared minimap section drives keyboard panning from the key helper', () => {
  const code = src('src/js/whiteboard/minimap-notes.js');
  assert.equal(code.includes('minimapPanFromKey(state.view, e.key)'), true);
  assert.equal(code.includes('labelMinimap(mini)'), true);
  assert.equal(code.includes('state.view.panX = next.panX;'), true);
  assert.equal(code.includes('state.view.panY = next.panY;'), true);
  assert.equal(code.includes('redraw();'), true);
  assert.equal(code.includes('renderMinimap();'), true);
  assert.equal(/^\s*wireMinimapKeyboard,\s*$/m.test(code), true, 'exported on the shared ctx');
});
