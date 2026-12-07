// A11Y (WCAG 2.1.1 / 4.1.2): the artifacts "+" create menu exposed role=menu
// and role=menuitem with aria-haspopup/aria-expanded, but had no keyboard
// support at all — no Escape dismissal, no arrow navigation, no roving
// tabindex. Keyboard users could not dismiss it or reach its four actions
// without a pointer. Scalar/attribute assertions only; no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;
globalThis.DOMParser = win.DOMParser;
globalThis.AppState = {
  currentChannel: { channel_type: 'text' },
  currentUser: { id: 'u1' },
};
win.AppState = globalThis.AppState;
win.hasPermission = () => false;
win.showToast = () => {};

const { ArtifactsPane } = await import('../../src/js/artifacts.js');

function setup() {
  document.getElementById('artifacts-create-menu')?.remove();
  document.body.innerHTML =
    '<div id="artifacts-pane" class="hidden"></div>' +
    '<button id="artifacts-toggle-btn">Artifacts</button>' +
    '<button id="artifacts-new-btn">New</button>';
  ArtifactsPane.init();
  const trigger = document.getElementById('artifacts-new-btn');
  trigger.focus();
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  return { trigger, menu: document.getElementById('artifacts-create-menu') };
}

function items(menu) {
  return [...menu.querySelectorAll('.artifacts-create-item')];
}

// Compare scalar attributes only: never assert on the DOM nodes themselves,
// which would make node:assert deep-diff happy-dom objects (OOM).
function activeAction() {
  return document.activeElement?.getAttribute('data-action') || null;
}

function key(el, value) {
  el.dispatchEvent(new win.KeyboardEvent('keydown', {
    key: value, bubbles: true, cancelable: true,
  }));
}

test('create menu items use roving tabindex with exactly one tab stop', () => {
  const { menu } = setup();
  assert.ok(menu, 'create menu rendered');
  const list = items(menu);
  assert.equal(list.length, 4, 'four create actions rendered');
  const stops = list.map((el) => el.getAttribute('tabindex'));
  assert.equal(stops.filter((v) => v === '0').length, 1, 'exactly one roving tab stop');
  assert.equal(stops.filter((v) => v === '-1').length, 3, 'other items left the tab order');
  assert.equal(stops[0], '0', 'first item is the initial tab stop');
  assert.equal(activeAction(), 'whiteboard', 'first enabled item focused on open');
});

test('ArrowDown moves focus and the tab stop to the next item and wraps', () => {
  const { menu } = setup();
  const list = items(menu);
  key(list[0], 'ArrowDown');
  assert.equal(activeAction(), 'plexiscribe', 'focus moved to second item');
  assert.equal(list[1].getAttribute('tabindex'), '0', 'second item is the tab stop');
  assert.equal(list[0].getAttribute('tabindex'), '-1', 'first item left the tab order');
  key(list[1], 'ArrowDown');
  assert.equal(activeAction(), 'plexiscript', 'focus moved to third item');
  key(list[2], 'ArrowDown');
  assert.equal(activeAction(), 'upload', 'focus moved to fourth item');
  key(list[3], 'ArrowDown');
  assert.equal(activeAction(), 'whiteboard', 'ArrowDown wraps to first item');
  assert.equal(list[0].getAttribute('tabindex'), '0', 'wrapped item is the tab stop');
});

test('ArrowUp moves focus backwards and wraps', () => {
  const { menu } = setup();
  const list = items(menu);
  key(list[0], 'ArrowUp');
  assert.equal(activeAction(), 'upload', 'ArrowUp wraps to last item');
  assert.equal(list[3].getAttribute('tabindex'), '0', 'last item is the tab stop');
  assert.equal(list[0].getAttribute('tabindex'), '-1', 'first item left the tab order');
});

test('Escape dismisses the menu, syncs aria-expanded and restores trigger focus', () => {
  const { trigger, menu } = setup();
  const list = items(menu);
  list[2].focus();
  assert.equal(activeAction(), 'plexiscript', 'an item has focus before Escape');
  key(list[2], 'Escape');
  assert.equal(document.getElementById('artifacts-create-menu'), null, 'menu removed on Escape');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger reports collapsed');
  assert.equal(document.activeElement?.id || null, 'artifacts-new-btn', 'focus restored to the trigger');
});

test('toggle-close removes stale keydown handlers before reopening', () => {
  const { trigger } = setup();
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(document.getElementById('artifacts-create-menu'), null, 're-click closes menu');
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  const menu = document.getElementById('artifacts-create-menu');
  assert.ok(menu, 'menu reopens');
  const list = items(menu);
  key(list[0], 'ArrowDown');
  assert.equal(activeAction(), 'plexiscribe', 'a single live handler advanced focus once');
});
