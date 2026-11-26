// A11Y (WCAG 4.1.2): the artifacts "+" control opens the create-artifact menu
// but never exposed aria-expanded/aria-haspopup, so assistive tech could not
// tell whether the disclosure was open or closed. The state also went stale
// on every dismissal path (menu item, outside click, trigger re-click).
// Scalar / attribute assertions only -- no happy-dom DOM deep-diff.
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
  return {
    trigger: document.getElementById('artifacts-new-btn'),
    menu: () => document.getElementById('artifacts-create-menu'),
  };
}

function openMenu(trigger) {
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  return document.getElementById('artifacts-create-menu');
}

test('create trigger advertises a collapsed menu before activation', () => {
  const { trigger } = setup();
  assert.equal(trigger.getAttribute('aria-haspopup'), 'menu', 'trigger declares menu popup');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger starts collapsed');
});

test('opening the create menu sets aria-expanded=true', () => {
  const { trigger, menu } = setup();
  assert.ok(openMenu(trigger), 'menu rendered on click');
  assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'trigger reports expanded while menu is open');
  assert.ok(menu(), 'menu still in the DOM');
});

test('activating a menu item sets aria-expanded=false', () => {
  const { trigger, menu } = setup();
  const created = openMenu(trigger);
  created.querySelector('[data-action="upload"]').click();
  assert.equal(menu(), null, 'menu removed after item activation');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger no longer reports expanded');
});

test('outside click sets aria-expanded=false', () => {
  const { trigger, menu } = setup();
  openMenu(trigger);
  const outside = document.createElement('div');
  document.body.appendChild(outside);
  outside.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(menu(), null, 'menu removed on outside click');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger state synced on outside click');
});

test('re-clicking the trigger toggles aria-expanded back to false', () => {
  const { trigger, menu } = setup();
  openMenu(trigger);
  trigger.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(menu(), null, 'menu removed on toggle closed');
  assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'trigger state synced on toggle closed');
});
