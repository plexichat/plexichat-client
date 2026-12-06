// Regression: the PlexiScript Quick Open combobox exposed role=combobox,
// aria-expanded, aria-controls, aria-autocomplete (per the earlier a11y test's
// own contract comment) and a synced aria-activedescendant, but the focused
// input never actually declared aria-autocomplete="list". Screen-reader users
// therefore got no hint that typing filters a list of suggested files.
// This pins the autocomplete attribute with scalar assertions only.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

test('the Quick Open combobox declares list autocomplete', () => {
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: {
      files: [{ id: 'a', name: 'alpha.js' }, { id: 'b', name: 'beta.js' }],
      recentFiles: [],
    },
    $: (id) => document.getElementById(id),
    switchActiveFile: () => {},
  };
  const palette = createQuickOpenPalette(ctx);
  palette.open();

  const input = document.querySelector('.plexiscript-quick-open-input');
  assert.equal(input.getAttribute('role'), 'combobox', 'the focused input is a combobox');
  assert.equal(input.getAttribute('aria-expanded'), 'true', 'the popup is announced open');
  assert.ok(input.getAttribute('aria-controls'), 'the combobox controls a popup');
  assert.equal(input.getAttribute('aria-autocomplete'), 'list',
    'the combobox announces list-style autocomplete');
  assert.equal(input.getAttribute('aria-activedescendant'),
    document.querySelector('.plexiscript-quick-open-row').id,
    'the active descendant stays in sync');

  palette.close();
});
