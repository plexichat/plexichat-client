/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): the Home tile in
 * the chat server rail was a clickable <div> sibling of the keyboard-operable
 * server rows. It had a pointer onclick but no tab stop, no button role and no
 * Enter/Space handler, so keyboard users could not return to Direct Messages.
 * Scalar / attribute assertions and committed-source checks only; no happy-dom
 * DOM deep diff (see scripts/run-node-test.mjs for why that is unsafe here).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  serverRailKeyActivates,
  labelServerRailItem,
  restoreServerRailFocus,
} from '../../src/js/modules/servers/parts/server-rail-keyboard.js';

function src(rel) {
  return readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');
}

function mockItem(initialAttrs = {}) {
  const attrs = { ...initialAttrs };
  return {
    attrs,
    setAttribute(name, value) { attrs[name] = value; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attrs, name); },
  };
}

test('home tile inherits button affordances without losing its name or title', () => {
  const home = mockItem({
    title: 'Home - Direct Messages & Friends',
    'aria-label': 'Home - Direct Messages & Friends',
  });
  labelServerRailItem(home, { label: 'Home - Direct Messages & Friends' });
  assert.equal(home.attrs.role, 'button');
  assert.equal(home.attrs.tabindex, '0');
  assert.equal(home.attrs['aria-label'], 'Home - Direct Messages & Friends');
  assert.equal(home.attrs.title, 'Home - Direct Messages & Friends');
});

test('home activation keys are Enter/Space and modified keys are ignored', () => {
  const activates = (e) => !(
    e.altKey || e.ctrlKey || e.metaKey || e.shiftKey
  ) && serverRailKeyActivates(e.key);
  assert.equal(serverRailKeyActivates('Enter'), true);
  assert.equal(serverRailKeyActivates(' '), true);
  assert.equal(activates({ key: 'Enter' }), true);
  assert.equal(activates({ key: ' ' }), true);
  assert.equal(activates({ key: 'Enter', ctrlKey: true }), false);
  assert.equal(activates({ key: ' ', shiftKey: true }), false);
  assert.equal(activates({ key: 'Enter', altKey: true }), false);
  assert.equal(activates({ key: 'ArrowDown' }), false);
});

test('restoreServerRailFocus keeps a stable fallback for the Home tile', () => {
  let focused = null;
  const rail = { focus() { focused = 'rail'; } };
  const doc = { querySelector(sel) { return sel === '#server-list' ? rail : null; } };
  assert.equal(restoreServerRailFocus(doc, 'home'), rail);
  assert.equal(focused, 'rail');
});

test('server-list wires Enter/Space onto the Home tile alongside its click path', () => {
  const code = src('src/js/modules/servers/parts/server-list.js');
  assert.equal(code.includes('labelServerRailItem(homeItem,'), true, 'home labelled with button semantics');
  assert.equal(code.includes('homeItem.dataset.railKeyBound'), true, 'binding guarded against duplicates');
  assert.equal(code.includes("homeItem.addEventListener('keydown', (keyEvent) =>"), true, 'keyboard path added');
  assert.equal(code.includes('serverRailKeyActivates(keyEvent.key)'), true, 'activation keys mapped');
  assert.equal(code.includes('keyEvent.altKey || keyEvent.ctrlKey || keyEvent.metaKey || keyEvent.shiftKey'), true, 'modified keys ignored');
  assert.equal(code.includes('keyEvent.preventDefault()'), true, 'default prevented (no double-fire)');
  assert.equal(code.includes("window.selectServer('home')"), true, 'same state write as pointer path');
  assert.equal(code.includes("restoreServerRailFocus(document, 'home')"), true, 'focus restored after re-render');
  assert.equal(code.includes("homeItem.onclick = () => window.selectServer('home')"), true, 'pointer path kept');
});
