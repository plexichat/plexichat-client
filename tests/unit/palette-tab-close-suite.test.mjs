// Regression: Tab must dismiss the suite command palette, keep aria-expanded
// in sync, and leave the browser's normal Tab focus move intact.
// Assertions are scalar/boolean only: no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

import { createCommandPalette } from '../../src/js/suite/shared/command-palette.js';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const COMMANDS = [
  { id: 'alpha', label: 'Alpha' },
  { id: 'beta', label: 'Beta' },
];

function makePalette() {
  const root = window.document.createElement('div');
  window.document.body.appendChild(root);
  const runs = [];
  const palette = createCommandPalette({
    root,
    doc: window.document,
    commands: () => COMMANDS,
    onRun: (command) => runs.push(command.id),
  });
  return { root, palette, runs };
}

function pressTab(target) {
  const event = new window.KeyboardEvent('keydown', {
    key: 'Tab', bubbles: true, cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

test('Tab closes the suite palette, syncs aria-expanded, and does not prevent focus movement', () => {
  const { root, palette } = makePalette();
  palette.open();
  const input = root.querySelector('.suite-palette-input');
  assert.equal(palette.isOpen(), true);
  assert.equal(input.getAttribute('aria-expanded'), 'true');
  assert.equal(root.classList.contains('hidden'), false);

  const event = pressTab(input);
  assert.equal(palette.isOpen(), false, 'palette is closed on Tab');
  assert.equal(input.getAttribute('aria-expanded'), 'false', 'aria-expanded follows visibility');
  assert.equal(root.classList.contains('hidden'), true, 'popup is hidden');
  assert.equal(event.defaultPrevented, false, 'normal Tab focus proceeds');
  palette.destroy();
});

test('Enter and arrow navigation still work after a Tab dismissal', () => {
  const { root, palette, runs } = makePalette();
  palette.open();
  pressTab(root.querySelector('.suite-palette-input'));

  palette.open();
  const input = root.querySelector('.suite-palette-input');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.equal(input.getAttribute('aria-activedescendant'), 'suite-palette-opt-1');
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  assert.deepEqual(runs, ['beta'], 'Enter still runs the highlighted command');
  palette.destroy();
});
