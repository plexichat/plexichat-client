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

const {
  installDataPanels,
  filterMatches,
  buildSortFilterPreview,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-data.js');

const GRID = [
  ['Name', 'Qty', 'Region'],
  ['Beta', 2, 'West'],
  ['Alpha', 1, 'East'],
  ['Gamma', 3, 'West'],
];

test('filterMatches handles every FILTER_OPERATOR family', () => {
  assert.equal(filterMatches('West', { operator: 'eq', value: 'West' }), true);
  assert.equal(filterMatches('2', { operator: 'eq', value: 2 }), true, 'numeric equality');
  assert.equal(filterMatches('2', { operator: 'neq', value: 2 }), false);
  assert.equal(filterMatches('10', { operator: 'gt', value: 2 }), true);
  assert.equal(filterMatches('2', { operator: 'gte', value: 2 }), true);
  assert.equal(filterMatches('1', { operator: 'lt', value: 2 }), true);
  assert.equal(filterMatches('2', { operator: 'lte', value: 2 }), true);
  assert.equal(filterMatches('Alphabet', { operator: 'contains', value: 'alpha' }), true);
  assert.equal(filterMatches('Beta', { operator: 'not_contains', value: 'z' }), true);
  assert.equal(filterMatches('  ', { operator: 'is_empty' }), true);
  assert.equal(filterMatches('x', { operator: 'is_not_empty' }), true);
  assert.equal(filterMatches('n/a', { operator: 'gt', value: 2 }), false, 'non-numeric cannot compare');
});

test('buildSortFilterPreview keeps the header and reports hidden rows', () => {
  const result = buildSortFilterPreview(GRID, {
    filters: [{ column: 2, operator: 'eq', value: 'West' }],
  });
  assert.deepEqual(result.headers, ['Name', 'Qty', 'Region']);
  assert.deepEqual(result.rows, [['Beta', 2, 'West'], ['Gamma', 3, 'West']]);
  assert.equal(result.total, 3);
  assert.equal(result.hidden, 1);
});

test('buildSortFilterPreview sorts numerically and supports multiple keys', () => {
  const result = buildSortFilterPreview(GRID, {
    sorts: [{ column: 1, direction: 'desc' }],
  });
  assert.deepEqual(result.rows.map((r) => r[0]), ['Gamma', 'Beta', 'Alpha']);

  const withTie = [
    ['h', 'h'], ['a', 2, 'x'], ['b', 2, 'y'], ['c', 1, 'z'],
  ];
  const multi = buildSortFilterPreview(withTie, {
    sorts: [{ column: 1, direction: 'asc' }, { column: 2, direction: 'asc' }],
  });
  assert.deepEqual(multi.rows.map((r) => r[0]), ['c', 'a', 'b'], 'secondary key breaks ties');
});

test('buildSortFilterPreview does not mutate the input grid', () => {
  const before = JSON.stringify(GRID);
  buildSortFilterPreview(GRID, { sorts: [{ column: 0, direction: 'desc' }] });
  assert.equal(JSON.stringify(GRID), before);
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
    readRangeData: () => ({ data: GRID.map((r) => [...r]) }),
    renderTable(grid) {
      const table = document.createElement('table');
      for (const row of grid) {
        const tr = document.createElement('tr');
        for (const value of row) {
          const cell = document.createElement('td');
          cell.textContent = String(value);
          tr.appendChild(cell);
        }
        table.appendChild(tr);
      }
      return table;
    },
    filterDescription: (c) => `${c.column} ${c.operator}`,
    usedRange: () => ({ minRow: 0, maxRow: 3, minCol: 0, maxCol: 2 }),
    setStatus: () => {},
    loadViewport: async () => {},
  };
  const state = {
    workbookId: '1', activeSheetId: 's1', revision: 1, canEdit: true,
    filters: [], cells: new Map(),
  };
  installDataPanels({ state, api });
  return { root, api, state };
}

test('sort/filter builder previews criteria live and applies filters on Apply', async () => {
  const { root, api, state } = makeCtx();
  api.openSortFilterPanel();
  const panel = root.querySelector('[aria-label="Sort & filter"]');
  assert.ok(panel, 'panel rendered');

  const preview = panel.querySelector('.plexisum-builder-preview');
  assert.equal(preview.querySelectorAll('tr').length, 4, 'header + 3 data rows initially');

  panel.querySelector('.sf-filter-column').value = '2';
  panel.querySelector('.sf-filter-operator').value = 'eq';
  panel.querySelector('.sf-filter-value').value = 'West';
  panel.querySelector('.sf-filter-add').click();
  assert.match(panel.querySelector('.plexisum-panel-hint:last-of-type').textContent, /2 of 3 rows shown/);
  assert.equal(preview.querySelectorAll('tr').length, 3, 'header + 2 matching rows');

  panel.querySelector('.sf-sort-column').value = '1';
  panel.querySelector('.sf-sort-direction').value = 'desc';
  panel.querySelector('.sf-sort-add').click();
  const firstDataRow = preview.querySelectorAll('tr')[1];
  assert.equal(firstDataRow.querySelector('td').textContent, 'Gamma', 'descending Qty puts Gamma first');

  panel.querySelector('.btn-primary').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(state.filters.length, 1);
  assert.equal(state.filters[0].column, 2);
});
