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
globalThis.fetch = async () => ({
  status: 200, ok: true, headers: { get: () => null }, json: async () => ({ items: [] }),
});

const { installFormattingPanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-formatting.js');

test('conditional preview trims trailing blank rows but keeps populated ones', () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const api = {
    cellKey: (r, c) => `${r}:${c}`,
    loadViewport: async () => {},
    setStatus: () => {},
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
  };
  const state = {
    workbookId: '1', activeSheetId: 's1', canEdit: true, conditionalFormats: [],
    cells: new Map([
      ['0:0', { value: 'Region', value_type: 'text' }],
      ['0:1', { value: 5, value_type: 'number' }],
      ['1:0', { value: 'East', value_type: 'text' }],
      ['1:1', { value: 12, value_type: 'number' }],
    ]),
  };
  installFormattingPanels({ state, root, api });
  api.openFormatRulesPanel();
  const panel = root.querySelector('[aria-label="Conditional formatting rules"]');
  const table = panel.querySelector('.plexisum-cf-preview table');
  assert.equal(table.querySelectorAll('tr').length, 2, 'the A1:C20 range previews only the two populated rows');
  assert.equal(table.querySelector('tr td').textContent, 'Region');

  // Expanding the populated area grows the preview again.
  state.cells.set('2:1', { value: 99, value_type: 'number' });
  panel.querySelector('.cf-rule-type').value = 'cell_value';
  panel.querySelector('.cf-rule-type').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(panel.querySelector('.plexisum-cf-preview table').querySelectorAll('tr').length, 3);
});
