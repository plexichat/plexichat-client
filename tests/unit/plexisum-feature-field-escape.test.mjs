/**
 * PlexiSum saved-feature pivot builder: field names come from (possibly shared)
 * sheet headers and are interpolated into <option value="..."> markup. The
 * mutable `window.escapeHtml` bridge can be replaced by DOM clobbering or
 * another page script, so escaping must use the statically imported helper.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
window.showToast = () => {};

// Pin the attack: the escape bridge is clobbered to an identity function. The
// pivot field picker must stay safe without ever consulting it.
window.escapeHtml = (value) => String(value);

const { installFeaturePanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-features.js');

const XSS = '<img src=x onerror="window.__pwned=1">';

function openPivotPanelWithHostileHeader() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
    readRangeData: () => ({ data: [[XSS, 'Qty'], ['a', 1]] }),
    // Force readRangeCells() to fall back to the selected data above.
    parseRangeBounds: () => null,
    appendSaveButton: () => {},
  };
  installFeaturePanels({
    state: { title: 'Sheet1', workbookId: 'w1', activeSheetId: 's1', cells: new Map() },
    root,
    api,
  });
  api.openPivotPanel();
  return root;
}

test('pivot field <option>s escape hostile sheet headers with a clobbered escape bridge', () => {
  const root = openPivotPanelWithHostileHeader();

  // No live element from the header payload may exist anywhere in the panel.
  assert.equal(root.querySelector('img'), null, 'no injected <img> element');

  const selects = [...root.querySelectorAll('.plexisum-pivot-builder select[aria-label^="Add field"]')];
  assert.ok(selects.length >= 2, 'the bucket field pickers rendered');
  let checked = 0;
  for (const select of selects) {
    for (const option of select.querySelectorAll('option')) {
      assert.equal(option.querySelector('*'), null, 'option has no child elements');
      assert.doesNotMatch(option.innerHTML, /<img\b/i, 'option markup has no live element');
      if (option.textContent.includes(XSS)) {
        checked += 1;
        assert.equal(option.getAttribute('value'), XSS, 'payload is literal attribute text, not markup');
      }
    }
  }
  assert.ok(checked >= 1, 'the hostile header reached a field picker and was escaped');
  assert.ok(
    selects.some((s) => [...s.options].some((o) => o.textContent === 'Qty')),
    'ordinary field names are unaffected',
  );
});
