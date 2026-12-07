// Regression: the PlexiScript IntelliSense completion popup is an autocomplete
// list driven by ArrowUp/ArrowDown, but its rows exposed no role=option /
// aria-selected and the focused editor never moved aria-activedescendant.
// Screen-reader users therefore got no announcement of the highlighted
// completion as they navigated. This pins the combobox/listbox contract.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;

const { createIntellisenseUX } = await import('../../src/js/plexiscript/intellisense-ux.js');

function makeUX() {
  const editorDom = document.createElement('div');
  document.body.appendChild(editorDom);
  const ctx = {
    state: { language: 'javascript', editor: { dom: editorDom } },
    getContent: () => 'f',
    getCursorPosition: () => ({ line: 1, ch: 2 }),
  };
  return { ux: createIntellisenseUX(ctx), editorDom };
}

function cleanup() {
  document.getElementById('plexiscript-ux-completions')?.remove();
}

test('completion rows expose role=option and an explicit aria-selected', () => {
  const { ux, editorDom } = makeUX();
  try {
    ux.showCompletions();
    const list = document.getElementById('plexiscript-ux-completions-list');
    assert.equal(list.getAttribute('role'), 'listbox', 'the popup is a listbox');
    const rows = [...list.querySelectorAll('.ps-ux-completion-item')];
    assert.ok(rows.length >= 2, 'several completions are rendered');
    rows.forEach((row) => {
      assert.equal(row.getAttribute('role'), 'option');
      assert.ok(['true', 'false'].includes(row.getAttribute('aria-selected')));
      assert.ok(row.id, 'each option has a stable id');
    });
    assert.equal(rows[0].getAttribute('aria-selected'), 'true');
    assert.equal(editorDom.getAttribute('aria-activedescendant'), rows[0].id,
      'the focused editor points at the active option');
  } finally {
    ux.closeAll();
    cleanup();
  }
});

test('arrow navigation moves aria-activedescendant and flips aria-selected', () => {
  const { ux, editorDom } = makeUX();
  try {
    ux.showCompletions();
    const rows = [...document.querySelectorAll('.ps-ux-completion-item')];
    assert.ok(rows.length >= 2);
    ux.setActive(1);
    assert.equal(editorDom.getAttribute('aria-activedescendant'), rows[1].id);
    assert.equal(rows[1].getAttribute('aria-selected'), 'true');
    assert.equal(rows[0].getAttribute('aria-selected'), 'false');
    ux.setActive(0);
    assert.equal(editorDom.getAttribute('aria-activedescendant'), rows[0].id);
  } finally {
    ux.closeAll();
    cleanup();
    assert.equal(editorDom.hasAttribute('aria-activedescendant'), false,
      'dismissal clears the active descendant');
  }
});
