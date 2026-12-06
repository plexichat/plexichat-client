// Accessibility regression (WCAG 1.3.1 / 4.1.2): the PlexiSum Conditional
// Format panel rendered its preview as a bare <table> with no accessible
// name -- no <caption>, aria-label or aria-labelledby. Screen readers
// announced an unlabeled data table. The fix names the table. This test
// asserts scalar attributes only (no happy-dom DOM deep-diff).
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

function previewTable() {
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
  return panel.querySelector('.plexisum-cf-preview table');
}

test('conditional-format preview table exposes an accessible name', () => {
  const table = previewTable();
  assert.ok(table, 'conditional-format preview must render a real table');
  const name = (table.getAttribute('aria-label') ||
    table.getAttribute('aria-labelledby') ||
    table.querySelector('caption')?.textContent || '').trim();
  assert.ok(name.length > 0, 'the preview table must be named for assistive tech');
});

test('conditional-format preview keeps data-table semantics and explicit label', () => {
  const table = previewTable();
  assert.match(table.className, /plexisum-data-table/);
  assert.equal(table.getAttribute('aria-label'), 'Conditional formatting preview');
});
