// Regression: the PlexiScribe table context menu was a mouse-only div with
// anonymous buttons -- no role="menu"/menuitem semantics, no focus moved into
// the menu, no Escape dismissal or focus restoration, and no arrow/roving tab
// stop. Keyboard users could not operate it at all. It must follow the same
// menu contract as the client's other ARIA menus.
//
// Scalar assertions only (focus identity, element presence, role/tabindex
// attributes) -- no happy-dom DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.HTMLElement = window.HTMLElement;
globalThis.Node = window.Node;
globalThis.Event = window.Event;

const { createNotesUi } = await import('../../src/js/plexiscribe/notes-ui.js');

function makeUi() {
  const editor = document.createElement('div');
  editor.innerHTML = '<table><tbody><tr><td>cell</td></tr></tbody></table>';
  document.body.appendChild(editor);
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.textContent = 'Table';
  document.body.appendChild(opener);
  opener.focus();
  const ui = createNotesUi({
    MODAL_ID: 'notes-modal',
    state: { editor: { element: editor }, dirty: false },
    $: () => null,
    emitGranularOps: () => {},
    pushUndoSnapshot: () => {},
    persistSnapshot: () => {},
    editorRoot: () => editor,
  });
  return { ui, editor, opener };
}

function mountedMenu() {
  return document.querySelector('.plexiscribe-table-menu');
}

function keydown(key) {
  const target = document.activeElement || document.body;
  target.dispatchEvent(new window.KeyboardEvent('keydown', {
    key, bubbles: true, cancelable: true,
  }));
}

test('table menu exposes ARIA menu semantics and enters focus on open', () => {
  mountedMenu()?.remove();
  const { ui, opener } = makeUi();

  ui.openTableMenu({ clientX: 40, clientY: 60, preventDefault() {} });

  const m = mountedMenu();
  assert.ok(m, 'menu mounted');
  assert.equal(m.getAttribute('role'), 'menu', 'menu has ARIA role');
  assert.ok(m.getAttribute('aria-label'), 'menu has an accessible name');
  const rows = [...m.querySelectorAll('[role="menuitem"]')];
  assert.equal(rows.length, 7, 'every action is a menuitem');
  assert.equal(document.activeElement === rows[0], true, 'focus enters the first item');
  assert.equal(rows[0].getAttribute('tabindex'), '0', 'first item is the roving stop');
  assert.equal(rows[1].getAttribute('tabindex'), '-1', 'other items leave the tab order');
  ui.closeTableMenu();
  assert.equal(document.activeElement === opener, true, 'close restores the opener');
});

test('Escape dismisses and restores focus; arrows rove the menu rows', () => {
  mountedMenu()?.remove();
  const { ui, opener } = makeUi();

  ui.openTableMenu({ clientX: 40, clientY: 60, preventDefault() {} });
  const rows = [...mountedMenu().querySelectorAll('[role="menuitem"]')];

  keydown('ArrowDown');
  assert.equal(document.activeElement === rows[1], true, 'ArrowDown moves focus');
  assert.equal(rows[1].getAttribute('tabindex'), '0', 'new item is the tab stop');
  assert.equal(rows[0].getAttribute('tabindex'), '-1', 'old item leaves the tab order');

  keydown('Escape');
  assert.equal(mountedMenu(), null, 'Escape removes the menu');
  assert.equal(document.activeElement === opener, true, 'focus returns to the opener');
});

test('dismissal does not restore focus to a detached opener', () => {
  mountedMenu()?.remove();
  const { ui, opener } = makeUi();

  ui.openTableMenu({ clientX: 40, clientY: 60, preventDefault() {} });
  opener.remove();
  ui.closeTableMenu();

  assert.equal(mountedMenu(), null, 'menu removed');
  assert.equal(document.activeElement === document.body, true, 'detached opener is not focused');
});
