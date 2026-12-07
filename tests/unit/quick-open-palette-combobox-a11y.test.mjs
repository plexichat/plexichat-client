// Regression: the PlexiScript Quick Open palette (Ctrl+P, the recency-aware
// quick-open-palette.js that plexiscript.js actually wires up) exposed
// role=combobox / role=listbox / role=option / aria-selected / aria-expanded,
// but the focused input never set aria-controls at the controlling listbox, and
// the listbox had no id to point at. Screen-reader users therefore got no
// programmatic link between the combobox and the result list it owns.
// This pins the combobox -> listbox relationship on the Quick Open surface.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

function makePalette(files) {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: { files, recentFiles: [] },
    $: (id) => document.getElementById(id),
    switchActiveFile: () => {},
  };
  return createQuickOpenPalette(ctx);
}

test('the Quick Open combobox controls its listbox via aria-controls', () => {
  const palette = makePalette([
    { id: 'a', name: 'alpha.js' },
    { id: 'b', name: 'beta.js' },
  ]);
  palette.open();

  const input = document.querySelector('.plexiscript-quick-open-input');
  const list = document.querySelector('.plexiscript-quick-open-list');

  assert.equal(input.getAttribute('role'), 'combobox', 'the focused input is a combobox');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 'the popup is announced open');
  assert.equal(list.getAttribute('role'), 'listbox', 'the popup is a listbox');

  assert.ok(list.id, 'the listbox has a stable id');
  assert.equal(input.getAttribute('aria-controls'), list.id,
    'aria-controls points at the listbox the combobox controls');

  palette.close();
});
