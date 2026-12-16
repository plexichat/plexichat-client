// A11Y: the artifacts "+" create toggle (openCreateMenu in artifacts.js)
// set aria-haspopup="menu" and painted aria-expanded, and the menu it
// creates has an id (artifacts-create-menu, role="menu"), but the trigger
// never named that whole menu via aria-controls. Same shape as the
// PlexiStash card-menu fix (3ae54d72). Unlike that persistent hidden menu,
// this menu node is removed on close, so aria-controls is set on open and
// removed on every close path instead of dangling at a missing id.
// Scalar/attribute assertions only; no happy-dom DOM deep-diff.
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
  return document.getElementById('artifacts-new-btn');
}

function openMenu(trigger) {
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  return document.getElementById('artifacts-create-menu');
}

function assertClosedNoStaleControls(trigger, label) {
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', `${label}: collapsed`);
  assert.equal(trigger.getAttribute('aria-controls'), null, `${label}: no stale aria-controls to a removed menu`);
  assert.equal(document.getElementById('artifacts-create-menu'), null, `${label}: menu removed`);
}

test('create toggle names the whole menu on open, with no stale reference while closed', () => {
  const trigger = setup();
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(trigger.getAttribute('aria-controls'), null, 'no aria-controls before the menu exists');

  const menu = openMenu(trigger);
  assert.ok(menu, 'menu rendered on click');
  assert.equal(menu.getAttribute('role'), 'menu');
  assert.equal(trigger.getAttribute('aria-controls'), menu.id, 'aria-controls names the whole menu');
  assert.equal(trigger.getAttribute('aria-controls'), 'artifacts-create-menu');
  assert.equal(trigger.getAttribute('aria-controls').trim().split(/\s+/).length, 1, 'exactly one controlled target');
  assert.notEqual(trigger.getAttribute('aria-controls'), menu.querySelector('.artifacts-create-item')?.id || 'x',
    'does not name only an inner menuitem');
  assert.equal(document.getElementById(trigger.getAttribute('aria-controls')) === menu, true,
    'aria-controls resolves to the menu element');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
});

test('menu-item activation clears aria-controls with aria-expanded', () => {
  const trigger = setup();
  const menu = openMenu(trigger);
  menu.querySelector('[data-action="upload"]').click();
  assertClosedNoStaleControls(trigger, 'after item activation');
});

test('toggle re-click clears aria-controls with aria-expanded', () => {
  const trigger = setup();
  openMenu(trigger);
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'after toggle re-click');
});

test('outside click clears aria-controls with aria-expanded', () => {
  const trigger = setup();
  openMenu(trigger);
  const outside = document.createElement('div');
  document.body.appendChild(outside);
  outside.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'after outside click');
});

test('Escape clears aria-controls with aria-expanded', () => {
  const trigger = setup();
  const menu = openMenu(trigger);
  const item = menu.querySelector('.artifacts-create-item');
  item.focus();
  item.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assertClosedNoStaleControls(trigger, 'after Escape');
});
