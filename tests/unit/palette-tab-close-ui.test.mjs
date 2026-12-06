// Regression: Tab must dismiss the dialog-backed ui/command-palette, keep
// aria-expanded in sync, and not be swallowed by the dialog's Tab focus trap.
// Assertions are scalar/boolean only: no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createCommandPalette } = await import('../../src/js/ui/command-palette.js');
const { closeActiveDialog } = await import('../../src/js/ui/dialog.js');

afterEach(() => {
  while (closeActiveDialog(null)) { /* drain */ }
  while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

function makePalette() {
  return createCommandPalette({
    commands: [
      { id: 'alpha', label: 'Alpha' },
      { id: 'beta', label: 'Beta' },
    ],
  }).open();
}

function pressTab(target) {
  const event = new window.KeyboardEvent('keydown', {
    key: 'Tab', bubbles: true, cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test('Tab closes the UI palette, syncs aria-expanded, and does not prevent focus movement', () => {
  const palette = makePalette();
  const search = palette.search;
  assert.equal(palette.dialog.isOpen, true);
  assert.equal(search.getAttribute('aria-expanded'), 'true', 'open state is announced');

  const event = pressTab(search);
  assert.equal(palette.dialog.isOpen, false, 'Tab dismisses the dialog');
  assert.equal(search.getAttribute('aria-expanded'), 'false', 'aria-expanded follows visibility');
  assert.equal(event.defaultPrevented, false, 'the dialog Tab trap does not block normal focus movement');
  palette.destroy();
});

test('Enter and Escape behavior is preserved', async () => {
  const palette = makePalette();
  palette.search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  palette.search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.equal((await palette.result).id, 'beta', 'Enter still resolves the highlighted command');

  const second = makePalette();
  second.search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(await second.result, null, 'Escape still resolves null');
});
