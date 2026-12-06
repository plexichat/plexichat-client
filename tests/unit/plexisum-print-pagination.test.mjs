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

test('paginateGrid splits by rows then columns', () => {
  const { pages, pageCount } = paginateGrid(GRID, { rowsPerPage: 2, colsPerPage: 2 });
  assert.equal(pageCount, 4);
  assert.deepEqual(pages[0].rows, [['h1', 'h2'], ['a', 'b']]);
  assert.deepEqual(pages[1].rows, [['h3', 'h4'], ['c', 'd']]);
  assert.deepEqual(pages[2].rows, [['e', 'f'], ['i', 'j']]);
  assert.equal(pages[0].rowStart, 0);
  assert.equal(pages[1].colStart, 2);
});

test('paginateGrid repeats the header row on later row bands', () => {
  const { pages } = paginateGrid(GRID, { rowsPerPage: 2, colsPerPage: 4, headerRow: true });
  assert.deepEqual(pages[0].rows, [['h1', 'h2', 'h3', 'h4'], ['a', 'b', 'c', 'd']]);
  assert.deepEqual(pages[1].rows, [['h1', 'h2', 'h3', 'h4'], ['e', 'f', 'g', 'h']]);
});

test('paginateGrid clamps page sizes and handles an empty grid', () => {
  assert.equal(paginateGrid(GRID, { rowsPerPage: 0, colsPerPage: 0 }).pageCount, 1);
  assert.equal(paginateGrid([], {}).pageCount, 0);
});

function makeCtx() {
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
  const state = {
    title: 'Report', workbookId: '1', activeSheetId: 's1',
    cells, hiddenRows: new Set(), hiddenColumns: new Set(),
  };
  installDataPanels({ state, api });
  return { root, api, state };
}

test('print panel paginates the preview and supports page navigation', () => {
  const { root, api } = makeCtx();
  api.openPrintPanel();
  const panel = root.querySelector('[aria-label="Print layout"]');
  assert.ok(panel);

  const label = panel.querySelector('.plexisum-print-page-label');
  assert.match(label.textContent, /^Page 1 of 1$/, 'whole range fits one page by default');

  panel.querySelector('[aria-label="Rows per page"]').value = '2';
  panel.querySelector('[aria-label="Rows per page"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  // Recompute coalesces `input` events on a timer; `change` is committed
  // immediately, so dispatch it too to observe the new page count synchronously.
  panel.querySelector('[aria-label="Rows per page"]').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.match(label.textContent, /^Page 1 of 2$/, 'two row bands now');

  panel.querySelector('[aria-label="Next page"]').click();
  assert.match(label.textContent, /^Page 2 of 2$/);
  assert.equal(panel.querySelector('[aria-label="Previous page"]').disabled, false);
  assert.equal(panel.querySelector('[aria-label="Next page"]').disabled, true);

  panel.querySelector('[aria-label="Page footer"]').value = 'Page {page} of {pages}';
  panel.querySelector('[aria-label="Page footer"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  panel.querySelector('[aria-label="Page footer"]').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(panel.querySelector('.plexisum-print-footer').textContent, 'Page 2 of 2');
  assert.ok(panel.querySelector('.plexisum-print-header').textContent.length > 0);
});

test('print preview skips hidden rows and columns', () => {
  const { root, api, state } = makeCtx();
  state.hiddenRows.add(1);
  state.hiddenColumns.add(2);
  state.hiddenColumns.add(3);
  api.openPrintPanel();
  const panel = root.querySelector('[aria-label="Print layout"]');
  const rows = panel.querySelectorAll('.plexisum-print-sheet table tr');
  assert.equal(rows.length, 3, 'one hidden row removed');
  assert.equal(rows[0].querySelectorAll('td').length, 2, 'two hidden columns removed');
});
