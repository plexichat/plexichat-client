// Regression: Tab must dismiss the PlexiScript Quick Open palette, keep
// aria-expanded in sync, and let normal focus proceed. Tab dismissal also
// stops focus from walking out of the still-visible popup into background
// controls. Assertions are scalar/boolean only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

const FILES = [
  { id: 'a', name: 'alpha.js' },
  { id: 'b', name: 'beta.js' },
];

function makePalette() {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: { files: FILES, recentFiles: [] },
    $: (id) => document.getElementById(id),
    switchActiveFile: () => {},
  };
  return createQuickOpenPalette(ctx);
}

function pressTab(target) {
  const event = new window.KeyboardEvent('keydown', {
    key: 'Tab', bubbles: true, cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test('Tab closes Quick Open, syncs aria-expanded, and does not prevent focus movement', () => {
  const palette = makePalette();
  palette.open();
  const input = document.querySelector('.plexiscript-quick-open-input');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 'open state is announced');

  const event = pressTab(input);
  assert.equal(palette.isOpen(), false, 'palette is closed on Tab');
  assert.equal(document.querySelector('.plexiscript-quick-open-input'), null, 'popup is removed');
  assert.equal(input.getAttribute('aria-expanded'), 'false', 'aria-expanded follows visibility');
  assert.equal(event.defaultPrevented, false, 'normal Tab focus proceeds');
});

test('Tab from a result row cannot escape a still-visible Quick Open popup', () => {
  const palette = makePalette();
  palette.open();
  const row = document.querySelector('.plexiscript-quick-open-row');
  assert.ok(row, 'a focusable result row is rendered');

  const event = pressTab(row);
  assert.equal(palette.isOpen(), false, 'Tab from inside the popup dismisses it');
  assert.equal(event.defaultPrevented, false, 'normal Tab focus proceeds');
});

test('Enter and Escape behavior is preserved in Quick Open', () => {
  let switched = null;
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: { files: FILES, recentFiles: [] },
    $: (id) => document.getElementById(id),
    switchActiveFile: (id) => { switched = id; },
  };
  const palette = createQuickOpenPalette(ctx);
  palette.open();
  const input = document.querySelector('.plexiscript-quick-open-input');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal(switched, 'a', 'Enter still opens the highlighted file');
  assert.equal(palette.isOpen(), false);

  palette.open();
  palette.onKeydown({ key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(palette.isOpen(), false, 'Escape still closes');
});
