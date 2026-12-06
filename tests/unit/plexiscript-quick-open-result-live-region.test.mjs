// Regression: the PlexiScript Quick Open palette's no-results message and its
// result count are dynamic status text written with textContent into a
// role=listbox, with no live region. Screen-reader users therefore never learn
// that a query matched nothing (or how many files it matched). The count must
// be mirrored into ONE persistent polite live region. Assertions are scalar /
// attribute-only — no happy-dom DOM deep-diff.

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

test('Quick Open result count is a persistent polite status live region', () => {
  const palette = makePalette();
  palette.open();
  try {
    const count = document.querySelector('.plexiscript-quick-open-count');
    assert.ok(count, 'count node exists');
    assert.equal(count.getAttribute('role'), 'status');
    assert.equal(count.getAttribute('aria-live'), 'polite');
    assert.equal(count.getAttribute('aria-atomic'), 'true');
    assert.equal(String(count.textContent), '2 matching files', 'open() announces the initial result set');
  } finally {
    palette.destroy();
  }
});

test('no-match and match queries update the live region text without losing semantics', () => {
  const palette = makePalette();
  palette.open();
  try {
    const count = document.querySelector('.plexiscript-quick-open-count');

    palette.render('zzzz-no-such-file');
    assert.equal(String(count.textContent), 'No matching files');
    assert.equal(count.getAttribute('role'), 'status', 'semantics survive updates');
    assert.equal(count.getAttribute('aria-live'), 'polite');

    palette.render('');
    assert.equal(String(count.textContent), '2 matching files');

    palette.render('alpha.js');
    assert.equal(String(count.textContent), '1 matching file');

    // An unchanged query must not churn the region (stale re-announce guard).
    const before = count.textContent;
    palette.render('alpha.js');
    assert.equal(String(count.textContent), String(before));
    assert.equal(count.getAttribute('role'), 'status');
    assert.equal(count.getAttribute('aria-live'), 'polite');
  } finally {
    palette.destroy();
  }
});
