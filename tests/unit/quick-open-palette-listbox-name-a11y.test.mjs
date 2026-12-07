// Regression: the PlexiScript Quick Open palette's role=listbox had no
// accessible name. Its combobox exposed aria-label/aria-controls and its rows
// exposed role=option/aria-selected/aria-activedescendant, but the result list
// itself was anonymous to a screen reader. This pins the accessible-name half
// of the combobox/listbox contract on the Quick Open surface.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

function makePalette() {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: {
      files: [
        { id: 'a', name: 'alpha.js' },
        { id: 'b', name: 'beta.js' },
      ],
      recentFiles: [],
    },
    $: (id) => document.getElementById(id),
    switchActiveFile: () => {},
  };
  return createQuickOpenPalette(ctx);
}

test('the Quick Open listbox has an accessible name', () => {
  const palette = makePalette();
  palette.open();

  const list = document.querySelector('.plexiscript-quick-open-list');
  assert.equal(list.getAttribute('role'), 'listbox', 'the popup is a listbox');

  const label = list.getAttribute('aria-label') || '';
  const labelledby = list.getAttribute('aria-labelledby') || '';
  assert.ok(
    label.trim() || labelledby.trim(),
    'the listbox has an accessible name via aria-label or aria-labelledby'
  );

  const rows = [...document.querySelectorAll('.plexiscript-quick-open-row')];
  assert.ok(rows.length > 0, 'file results render as rows');
  for (const row of rows) {
    assert.equal(row.getAttribute('role'), 'option', 'each result row is a listbox option');
  }

  palette.close();
});
