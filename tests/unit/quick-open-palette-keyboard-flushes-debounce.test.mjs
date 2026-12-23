// Usability regression: free-text filtering in the PlexiScript Quick Open
// palette is debounced, but ArrowDown/ArrowUp/Enter run synchronously. Inside
// the debounce window they used to act on the previous (stale) result list:
// Enter could open the file that no longer matched the typed query, and an
// arrow key could highlight a row from the old list that the pending render
// then silently replaced. Assertions stay scalar/attribute-only on purpose:
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/' });
globalThis.window = win;
globalThis.document = win.document;

const { createQuickOpenPalette } = await import('../../src/js/plexiscript/quick-open-palette.js');

function makePalette() {
  const opened = [];
  const ctx = {
    MODAL_ID: 'plexiscript-modal',
    state: {
      files: [
        { id: 'a', name: 'alpha.js' },
        { id: 'b', name: 'beta.js' },
        { id: 'c', name: 'gamma.js' },
      ],
      recentFiles: [],
    },
    $: (id) => document.getElementById(id),
    switchActiveFile: (id) => opened.push(id),
  };
  return { palette: createQuickOpenPalette(ctx), opened };
}

function type(value) {
  const input = document.querySelector('.plexiscript-quick-open-input');
  input.value = value;
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
  return input;
}

function key(input, name) {
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
}

test('Enter applies a pending typed query before opening the active file', () => {
  const { palette, opened } = makePalette();
  palette.open();
  const input = type('gamma');

  // Debounced: the typed query has not been applied to the list yet.
  assert.equal(document.querySelectorAll('.plexiscript-quick-open-row').length, 3);

  key(input, 'Enter');
  assert.deepEqual(opened, ['c'], 'Enter must open the file matching the typed query');
});

test('ArrowDown applies a pending typed query before moving the highlight', () => {
  const { palette } = makePalette();
  palette.open();
  const input = type('gamma');

  key(input, 'ArrowDown');

  const rows = [...document.querySelectorAll('.plexiscript-quick-open-row')];
  assert.equal(rows.length, 1, 'navigation must see the filtered list, not the stale one');
  assert.equal(rows[0].getAttribute('aria-selected'), 'true');
  assert.equal(input.getAttribute('aria-activedescendant'), rows[0].id);
  palette.close();
});
