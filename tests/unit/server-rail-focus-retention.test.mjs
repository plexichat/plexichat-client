/**
 * Regression: renderServerList() reconciles the rail by moving rows with
 * insertBefore (server reorder) and removing rows for servers that were
 * deleted or left. Both operations detach the node, and the browser blurs a
 * detached focused element to <body> -- a keyboard user lost their place in
 * the rail on every refresh. The helpers below remember the focused row and
 * put focus back only when it was actually lost. Plain object stubs and
 * scalar/attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  captureServerRailFocus,
  restoreServerRailFocusAfterRender,
} from '../../src/js/modules/servers/parts/server-rail-keyboard.js';

function stubItem(id) {
  return {
    getAttribute(name) { return name === 'data-server-id' ? id : null; },
  };
}

function stubDoc({ activeElement = null, row = null, rail = null } = {}) {
  return {
    activeElement,
    body: { tagName: 'BODY' },
    documentElement: { tagName: 'HTML' },
    querySelector(sel) {
      if (sel.includes('data-server-id="42"')) return row;
      return sel === '#server-list' ? rail : null;
    },
  };
}

test('captureServerRailFocus remembers only a focused server rail row', () => {
  const active = {
    closest(sel) { return sel === '.server-item[data-server-id]' ? stubItem('42') : null; },
  };
  assert.equal(captureServerRailFocus(stubDoc({ activeElement: active })), '42');

  const elsewhere = { closest() { return null; } };
  assert.equal(captureServerRailFocus(stubDoc({ activeElement: elsewhere })), null);
  assert.equal(captureServerRailFocus(stubDoc({ activeElement: { tagName: 'BODY' } })), null);
  assert.equal(captureServerRailFocus(stubDoc()), null);
  assert.equal(captureServerRailFocus(null), null);
});

test('restore is a no-op while focus is still on a live element', () => {
  let focused = null;
  const live = { isConnected: true, focus() { focused = 'live'; } };
  const row = { isConnected: true, focus() { focused = 'row'; } };
  const doc = stubDoc({ activeElement: live, row });

  assert.equal(restoreServerRailFocusAfterRender(doc, '42'), null);
  assert.equal(focused, null, 'a background re-render never steals focus');
});

test('restore refocuses the same row after a reorder blurred it to <body>', () => {
  let focusedWith = null;
  const row = {
    isConnected: true,
    focus(options) { focusedWith = options; },
  };
  const doc = stubDoc({ row });
  doc.activeElement = doc.body; // insertBefore detached the focused row

  assert.equal(restoreServerRailFocusAfterRender(doc, '42'), row);
  assert.deepEqual(focusedWith, { preventScroll: true });
});

test('restore falls back to the rail container when the focused server was removed', () => {
  const attrs = {};
  let focusedWith = null;
  const rail = {
    isConnected: true,
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
    setAttribute(name, value) { attrs[name] = value; },
    focus(options) { focusedWith = options; },
  };
  const doc = stubDoc({ rail });
  doc.activeElement = doc.body; // remove() detached the focused row

  assert.equal(restoreServerRailFocusAfterRender(doc, '42'), rail);
  assert.equal(attrs.tabindex, '-1', 'fallback gets a programmatic tab stop');
  assert.deepEqual(focusedWith, { preventScroll: true });
});

test('restore tolerates missing input and never runs without a captured id', () => {
  const doc = stubDoc({ activeElement: { isConnected: true } });
  assert.equal(restoreServerRailFocusAfterRender(doc, null), null);
  assert.equal(restoreServerRailFocusAfterRender(doc, ''), null);
  assert.equal(restoreServerRailFocusAfterRender(null, '42'), null);
});

test('renderServerList captures before reconciling and restores after removals', () => {
  const code = readFileSync(
    new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url), 'utf8');

  const capture = code.indexOf('const focusedServerId = captureServerRailFocus(document);');
  const reconcile = code.indexOf('AppState.servers.forEach(server => {');
  const removals = code.indexOf('existingMap.forEach(el => el.remove());');
  const restore = code.indexOf('restoreServerRailFocusAfterRender(document, focusedServerId);');

  assert.equal(capture >= 0, true, 'focused row is captured');
  assert.equal(reconcile > capture, true, 'capture happens before rows are moved');
  assert.equal(removals > reconcile, true, 'rows are removed after reconciling');
  assert.equal(restore > removals, true, 'focus is restored after removals');
});
