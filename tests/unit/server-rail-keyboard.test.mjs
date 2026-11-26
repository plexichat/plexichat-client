/**
 * Regression (WCAG 2.1.1 Keyboard / 4.1.2 Name, Role, Value): the chat server
 * rail rows were clickable <div>s wired to `click` only -- no tab stop, no
 * button role, no key handler and no server-switch command reachable from the
 * keyboard. Keyboard users could not switch servers at all. Scalar / attribute
 * assertions only (pure helpers + committed-source checks); no happy-dom DOM
 * deep diff (see scripts/run-node-test.mjs for why that is unsafe here).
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

test('serverRailKeyActivates accepts button keys and ignores the rest', () => {
  assert.equal(serverRailKeyActivates('Enter'), true);
  assert.equal(serverRailKeyActivates(' '), true);
  assert.equal(serverRailKeyActivates('Spacebar'), true);
  assert.equal(serverRailKeyActivates('ArrowDown'), false);
  assert.equal(serverRailKeyActivates('Tab'), false);
  assert.equal(serverRailKeyActivates(undefined), false);
});

test('labelServerRailItem adds a tab stop, role, name and hint without stomping existing attributes', () => {
  const item = mockItem();
  const attrs = labelServerRailItem(item, { label: 'Select server Alpha' });
  assert.equal(attrs.tabindex, '0');
  assert.equal(item.attrs.role, 'button');
  assert.equal(item.attrs.tabindex, '0');
  assert.match(item.attrs['aria-label'], /Select server Alpha/);
  assert.match(item.attrs.title, /Enter \/ Space/);

  const existing = mockItem({ title: 'Keep me' });
  labelServerRailItem(existing, { label: 'Beta' });
  assert.equal(existing.attrs.title, 'Keep me');
  assert.equal(existing.attrs.tabindex, '0');
});

test('labelServerRailItem tolerates a missing element', () => {
  assert.equal(labelServerRailItem(null).tabindex, '0');
});

test('restoreServerRailFocus refocuses the matching rail row and is defensive', () => {
  let focused = null;
  const row = { focus(options) { focused = { options }; } };
  const doc = { querySelector(sel) { return sel.includes('data-server-id="42"') ? row : null; } };
  assert.equal(restoreServerRailFocus(doc, 42), row);
  assert.deepEqual(focused, { options: { preventScroll: true } });
  assert.equal(restoreServerRailFocus(doc, 7), null);
  assert.equal(restoreServerRailFocus(null, 42), null);
  assert.equal(restoreServerRailFocus({}, 42), null);
  assert.equal(restoreServerRailFocus(doc, ''), null);
});

test('server-list wires keyboard switching onto each server rail row alongside the click path', () => {
  const code = src('src/js/modules/servers/parts/server-list.js');
  assert.equal(code.includes("from './server-rail-keyboard.js'"), true, 'imports the shared helper');
  assert.equal((code.match(/labelServerRailItem\(item,/g) || []).length === 1, true, 'row is labelled with a tab stop');
  assert.equal((code.match(/item\.addEventListener\('click', \(\) => window\.selectServer\(server\.id\)\)/g) || []).length === 1, true, 'pointer path kept');
  assert.equal((code.match(/item\.addEventListener\('keydown', \(keyEvent\)/g) || []).length === 1, true, 'keyboard path added');
  assert.equal(code.includes('serverRailKeyActivates(keyEvent.key)'), true, 'activation keys mapped');
  assert.equal((code.match(/window\.selectServer\(server\.id\)/g) || []).length >= 2, true, 'both paths write the same state');
  assert.equal(code.includes('restoreServerRailFocus(document, serverId)'), true, 'focus restored after re-render');
});
