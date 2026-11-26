// A11Y (WCAG 4.1.2): the artifacts "+" create control opens a dropdown menu
// whose container had no role="menu"/accessible name and whose action buttons
// had no role="menuitem". Assistive tech therefore announced a stray group of
// buttons instead of a named menu. Scalar/attribute assertions only; no
// happy-dom DOM deep-diff.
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

function openMenu() {
  document.getElementById('artifacts-create-menu')?.remove();
  document.body.innerHTML =
    '<div id="artifacts-pane" class="hidden"></div>' +
    '<button id="artifacts-toggle-btn">Artifacts</button>' +
    '<button id="artifacts-new-btn">New</button>';
  ArtifactsPane.init();
  const btn = document.getElementById('artifacts-new-btn');
  btn.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true }));
  return document.getElementById('artifacts-create-menu');
}

test('artifacts create dropdown exposes menu role and accessible name', () => {
  const menu = openMenu();
  assert.ok(menu, 'create menu rendered on click');
  assert.equal(menu.getAttribute('role'), 'menu', 'container has role=menu');
  const name = menu.getAttribute('aria-label');
  assert.ok(name && name.trim().length > 0, 'menu has a non-empty accessible name');
});

test('artifacts create items expose menuitem role', () => {
  const menu = openMenu();
  const items = [...menu.querySelectorAll('.artifacts-create-item')];
  assert.equal(items.length, 4, 'four create actions rendered');
  for (const item of items) {
    assert.equal(item.getAttribute('role'), 'menuitem', `${item.dataset.action} has role=menuitem`);
  }
});
