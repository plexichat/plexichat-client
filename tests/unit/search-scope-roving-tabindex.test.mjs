// UX-127 regression: the message-search scope strip ("This channel" / "This
// server" / "Everywhere") rendered three native <button> chips -- three Tab
// stops -- and the click/reset handlers moved the `.active` class and
// aria-pressed without re-deriving the tab stop. Plain-stub scalar/attribute
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  scopeTabStop,
  scopeTabIndex,
  applyScopeRovingTabindex,
} from '../../src/js/modules/messages/search-scope-tabindex.js';

const SCOPES = ['channel', 'server', 'global'];
const chips = () => SCOPES.map((scope) => ({ dataset: { scope }, tabIndex: 7 }));
const tabStops = (list) => list.reduce((n, chip) => n + (chip.tabIndex === 0 ? 1 : 0), 0);

test('scopeTabStop derives the sole tab stop from the active scope', () => {
  assert.equal(scopeTabStop(SCOPES, 'channel'), 0);
  assert.equal(scopeTabStop(SCOPES, 'server'), 1);
  assert.equal(scopeTabStop(SCOPES, 'global'), 2);
  assert.equal(scopeTabStop(SCOPES, 'unknown'), 0, 'unknown scope -> first chip');
  assert.equal(scopeTabStop([], 'channel'), -1, 'empty group has no tab stop');
});

test('scopeTabIndex reflects the active flag', () => {
  assert.equal(scopeTabIndex(true), 0);
  assert.equal(scopeTabIndex(false), -1);
});

test('render gives exactly one tab stop from the active flag', () => {
  const list = chips();
  assert.equal(applyScopeRovingTabindex(list, 'channel'), 0);
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
  assert.equal(list[1].tabIndex, -1);
  assert.equal(list[2].tabIndex, -1);
});

test('a selection change re-derives the single tab stop', () => {
  const list = chips();
  applyScopeRovingTabindex(list, 'channel');
  assert.equal(tabStops(list), 1);
  applyScopeRovingTabindex(list, 'server');
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, -1);
  assert.equal(list[1].tabIndex, 0);
  applyScopeRovingTabindex(list, 'global');
  assert.equal(tabStops(list), 1);
  assert.equal(list[1].tabIndex, -1);
  assert.equal(list[2].tabIndex, 0);
});

test('reset to channel returns the sole tab stop to the first chip', () => {
  const list = chips();
  applyScopeRovingTabindex(list, 'global');
  assert.equal(list[2].tabIndex, 0);
  applyScopeRovingTabindex(list, 'channel');
  assert.equal(tabStops(list), 1);
  assert.equal(list[0].tabIndex, 0);
  assert.equal(list[2].tabIndex, -1);
});

test('message-ui wires the helper into render, selection and reset paths', () => {
  const src = readFileSync(new URL(
    '../../src/js/modules/messages/message-ui.js', import.meta.url), 'utf8');
  assert.equal(src.includes(
    "import { applyScopeRovingTabindex } from './search-scope-tabindex.js';"), true);
  const call = "applyScopeRovingTabindex(modal.querySelectorAll('.scope-btn'), searchActiveScope);";
  assert.equal(src.split(call).length - 1, 3,
    'render, selection and reset each re-derive the tab stop');
});
