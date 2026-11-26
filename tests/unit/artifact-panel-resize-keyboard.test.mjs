/**
 * Regression (WCAG 2.1.1 Keyboard): the floating Artifact Panel resize grip
 * was a role=separator wired to mousedown only -- no tab stop, no key handler,
 * so keyboard users could not resize the panel at all. Scalar / attribute
 * assertions only (pure helpers + committed-source checks); no happy-dom DOM
 * deep diff (see scripts/run-node-test.mjs for why that is unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MIN_PANEL_WIDTH,
  MIN_PANEL_HEIGHT,
  RESIZE_KEY_STEP,
  resizeFromDelta,
  resizeDeltaFromKey,
  panelSize,
  labelResizeHandle,
} from '../../src/js/artifact-panel-resize-keyboard.js';

function src(rel) {
  return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

function mockHandle() {
  const attrs = {};
  return {
    attrs,
    tabIndex: -1,
    setAttribute(name, value) { attrs[name] = value; },
  };
}

test('resizeFromDelta applies the same bounds as the pointer drag path', () => {
  assert.deepEqual(resizeFromDelta(400, 300, 40, 25), { width: 440, height: 325 });
  assert.deepEqual(resizeFromDelta(400, 300, -400, -400), { width: MIN_PANEL_WIDTH, height: MIN_PANEL_HEIGHT });
  assert.deepEqual(resizeFromDelta(400, 300, -60, -80), { width: 340, height: 220 });
  // Number(null) coerces to 0, so the width clamp still lands on the minimum.
  assert.deepEqual(resizeFromDelta(null, undefined, 10, 10), { width: MIN_PANEL_WIDTH, height: MIN_PANEL_HEIGHT + 10 });
});

test('resizeDeltaFromKey maps arrow keys and ignores unrelated keys', () => {
  assert.deepEqual(resizeDeltaFromKey('ArrowRight'), { dw: RESIZE_KEY_STEP, dh: 0 });
  assert.deepEqual(resizeDeltaFromKey('ArrowLeft'), { dw: -RESIZE_KEY_STEP, dh: 0 });
  assert.deepEqual(resizeDeltaFromKey('ArrowDown'), { dw: 0, dh: RESIZE_KEY_STEP });
  assert.deepEqual(resizeDeltaFromKey('ArrowUp'), { dw: 0, dh: -RESIZE_KEY_STEP });
  assert.deepEqual(resizeDeltaFromKey('ArrowRight', true), { dw: RESIZE_KEY_STEP * 4, dh: 0 });
  assert.equal(resizeDeltaFromKey('Tab'), null);
  assert.equal(resizeDeltaFromKey('Enter'), null);
  assert.equal(resizeDeltaFromKey('Delete'), null);
});

test('panelSize prefers inline px values, then a measured rect, then the minima', () => {
  assert.deepEqual(
    panelSize({ style: { width: '500px', height: '400px' } }, { width: 100, height: 100 }),
    { width: 500, height: 400 },
  );
  assert.deepEqual(panelSize({ style: {} }, { width: 640, height: 480 }), { width: 640, height: 480 });
  assert.deepEqual(panelSize({ style: {} }, null), { width: MIN_PANEL_WIDTH, height: MIN_PANEL_HEIGHT });
});

test('labelResizeHandle adds a tab stop, value semantics and an arrow-key hint', () => {
  const handle = mockHandle();
  const attrs = labelResizeHandle(handle, { width: 512, height: 384 });
  assert.equal(attrs.tabindex, '0');
  assert.equal(handle.tabIndex, 0);
  assert.equal(handle.attrs.tabindex, '0');
  assert.equal(handle.attrs['aria-valuemin'], String(MIN_PANEL_WIDTH));
  assert.equal(handle.attrs['aria-valuenow'], '512');
  assert.equal(handle.attrs['aria-valuetext'], '512 by 384 pixels');
  assert.match(handle.attrs.title, /arrow keys/i);
});

test('artifact panel keeps the pointer path and adds a keyboard path on the same size state', () => {
  const code = src('src/js/artifact-panel.js');
  assert.equal(code.includes("from './artifact-panel-resize-keyboard.js'"), true, 'imports the shared helper');
  assert.equal(/resizeHandle\.addEventListener\("mousedown"/.test(code), true, 'pointer path kept');
  assert.equal(/resizeHandle\.addEventListener\("keydown"/.test(code), true, 'keyboard path added');
  assert.equal((code.match(/labelResizeHandle\(resizeHandle,/g) || []).length >= 1, true, 'grip is labelled with a tab stop');
  assert.equal((code.match(/applyPanelSize\(panel, resizeHandle,/g) || []).length >= 2, true, 'both paths write size');
  assert.equal(code.includes('resizeFromDelta(record.resizeData.origW, record.resizeData.origH, dw, dh)'), true, 'pointer uses shared clamp');
  assert.equal(code.includes('resizeDeltaFromKey(e.key, e.shiftKey)'), true, 'keyboard delta mapped');
  assert.equal(code.includes('resizeFromDelta(size.width, size.height, delta.dw, delta.dh)'), true, 'keyboard uses shared clamp');
  assert.equal(code.includes('aria-valuenow'), true, 'value announced');
  assert.equal(/class="artifact-panel-resize-handle"[^>]*tabindex/.test(code), false, 'embedded hidden grip stays out of tab order');
});
