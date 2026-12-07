// Regression: the PlexiSum shortcut registry listens on document keydown in
// the capture phase and calls stopPropagation() on a match. RIBBON_SHORTCUTS
// bound Export CSV to Ctrl+Shift+D -- the same chord the grid and the sheet
// menu advertise for "Duplicate sheet" (grid.js handles it in the bubble
// phase). The global binding therefore won every press: Ctrl+Shift+D exported
// a CSV and the sheet-duplicate shortcut was unreachable, contradicting the
// visible sheet menu hint. Scalar counters only; no DOM deep-diff.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { RIBBON_SHORTCUTS, installShortcuts, normalizeCombo } = await import(
  '../../src/js/suite/apps/plexisum/local-viewer/shortcuts.js',
);

test('the ribbon catalog has no duplicate combos after normalization', () => {
  const seen = new Set();
  for (const action of RIBBON_SHORTCUTS) {
    const combo = normalizeCombo(action.combo);
    assert.equal(seen.has(combo), false, `${action.id} reuses ${combo}`);
    seen.add(combo);
  }
});

test('Ctrl+Shift+D reaches the sheet duplicate handler, not Export CSV', () => {
  const host = window.document.createElement('div');
  window.document.body.appendChild(host);
  let csvExports = 0;
  let duplicates = 0;
  const api = { exportCsv: () => { csvExports += 1; } };
  installShortcuts({ api, toolbar: window.document.createElement('div') });

  // Mirrors handleGridKeydown()'s sheet-actions branch (bubble phase on host).
  host.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.shiftKey
      && String(event.key).toLowerCase() === 'd') duplicates += 1;
  });

  host.dispatchEvent(new window.KeyboardEvent('keydown', {
    key: 'D', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true,
  }));

  assert.equal(duplicates, 1, 'the sheet duplicate chord is not swallowed');
  assert.equal(csvExports, 0, 'Export CSV no longer claims Ctrl+Shift+D');
  const exportBinding = RIBBON_SHORTCUTS.find((action) => action.id === 'export-csv');
  assert.notEqual(normalizeCombo(exportBinding.combo), 'Ctrl+Shift+D',
    'the catalog keeps Ctrl+Shift+D free for the sheet action');
  api.disposeShortcuts();
  host.remove();
});
