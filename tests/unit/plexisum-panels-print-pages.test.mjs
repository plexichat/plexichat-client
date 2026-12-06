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
window.escapeHtml = (value) => String(value);

const { paginateGrid, installDataPanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-data.js');

const GRID = [
  ['h1', 'h2', 'h3', 'h4'],
  ['a', 'b', 'c', 'd'],
  ['e', 'f', 'g', 'h'],
  ['i', 'j', 'k', 'l'],
];

test('repeated header consumes a page row slot', () => {
  const { pages, pageCount } = paginateGrid(GRID, {
    rowsPerPage: 2, colsPerPage: 4, headerRow: true,
  });
  assert.equal(pageCount, 2);
  assert.deepEqual(pages[0].rows, [['h1', 'h2', 'h3', 'h4'], ['a', 'b', 'c', 'd']]);
  assert.deepEqual(pages[1].rows, [['h1', 'h2', 'h3', 'h4'], ['e', 'f', 'g', 'h']]);
});

test('navigation preserves the live label element across recomputes', () => {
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
    cellKey: (r, c) => `${r}:${c}`,
    usedRange: () => ({ minRow: 0, maxRow: 3, minCol: 0, maxCol: 3 }),
    renderTable(grid) {
      const table = document.createElement('table');
      for (const row of grid) {
        const tr = document.createElement('tr');
        for (const value of row) {
          const td = document.createElement('td');
          td.textContent = String(value);
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      return table;
    },
  };
  const cells = new Map();
  GRID.forEach((row, r) => row.forEach((value, c) => cells.set(`${r}:${c}`, { value, value_type: 'text' })));
  installDataPanels({
    state: { title: 'Report', workbookId: '1', activeSheetId: 's1', cells, hiddenRows: new Set(), hiddenColumns: new Set() },
    api,
  });
  api.openPrintPanel();
  const panel = root.querySelector('[aria-label="Print layout"]');
  const label = panel.querySelector('.plexisum-print-page-label');
  assert.equal(label.textContent, 'Page 1 of 1');

  const rowsInput = panel.querySelector('[aria-label="Rows per page"]');
  rowsInput.value = '2';
  rowsInput.dispatchEvent(new window.Event('input', { bubbles: true }));
  // Recompute coalesces `input` events on a timer; `change` is committed
  // immediately, so dispatch it too to observe the new page count synchronously.
  rowsInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(label.textContent, 'Page 1 of 2', 'the same label node reflects the new page count');
  assert.equal(label.isConnected, true);

  panel.querySelector('[aria-label="Next page"]').click();
  assert.equal(label.textContent, 'Page 2 of 2');
  assert.equal(panel.querySelector('[aria-label="Next page"]').disabled, true);
  assert.equal(panel.querySelector('[aria-label="Previous page"]').disabled, false);

  panel.querySelector('[aria-label="Page footer"]').value = 'Page {page} of {pages}';
  panel.querySelector('[aria-label="Page footer"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  panel.querySelector('[aria-label="Page footer"]').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(panel.querySelector('.plexisum-print-footer').textContent, 'Page 2 of 2');
});
