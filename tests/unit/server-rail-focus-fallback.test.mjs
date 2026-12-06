/**
 * UX-75 regression: activating a server rail row re-renders the rail. When the
 * row is gone (server removed / list rebuilt without it), the old helper
 * returned null and focus landed on a detached node -> <body>. Verify the
 * deterministic fallback to the stable #server-list container. Plain object
 * stubs and scalar/attribute assertions only; no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { restoreServerRailFocus } from '../../src/js/modules/servers/parts/server-rail-keyboard.js';

function stubNode(opts = {}) {
  const attrs = { ...(opts.attrs || {}) };
  return {
    isConnected: opts.connected !== false,
    attrs,
    focusedWith: null,
    setAttribute(name, value) { attrs[name] = value; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
    focus(options) { this.focusedWith = options; },
  };
}

test('missing row falls back to the stable rail container', () => {
  const rail = stubNode({ attrs: { tabindex: '0' } });
  const doc = { querySelector(sel) { return sel === '#server-list' ? rail : null; } };
  const focused = restoreServerRailFocus(doc, 'gone');
  assert.equal(focused, rail);
  assert.equal(rail.focusedWith?.preventScroll, true);
  assert.equal(rail.attrs.tabindex, '0', 'existing tab stop is not overwritten');
});

test('detached row is not focused; fallback container becomes focusable', () => {
  const removed = stubNode({ connected: false });
  const rail = stubNode();
  const doc = {
    querySelector(sel) {
      if (sel.includes('data-server-id')) return removed;
      return sel === '#server-list' ? rail : null;
    },
  };
  const focused = restoreServerRailFocus(doc, 7);
  assert.equal(focused, rail);
  assert.equal(removed.focusedWith, null, 'detached row is never focused');
  assert.equal(rail.attrs.tabindex, '-1', 'fallback gains a programmatic tab stop');
  assert.equal(rail.focusedWith?.preventScroll, true);
});

test('live row still wins; null only when no live target exists', () => {
  const row = stubNode();
  const rail = stubNode();
  const doc = {
    querySelector(sel) {
      if (sel.includes('data-server-id="42"')) return row;
      return sel === '#server-list' ? rail : null;
    },
  };
  assert.equal(restoreServerRailFocus(doc, 42), row);
  assert.equal(row.focusedWith?.preventScroll, true);
  assert.equal(rail.focusedWith, null, 'fallback untouched when the row is live');

  const empty = { querySelector() { return null; } };
  assert.equal(restoreServerRailFocus(empty, 42), null);
  assert.equal(restoreServerRailFocus(null, 42), null);
  assert.equal(restoreServerRailFocus({}, 42), null);
  assert.equal(restoreServerRailFocus(doc, ''), null);
});

test('server-list still routes keyboard activation through the restore helper', () => {
  const code = readFileSync(new URL('../../src/js/modules/servers/parts/server-list.js', import.meta.url), 'utf8');
  assert.equal(code.includes('restoreServerRailFocus(document, serverId)'), true);
});
