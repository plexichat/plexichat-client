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

const {
  pivotFields,
  pivotConfigFromBuckets,
  installFeaturePanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-features.js');

const DATA = [
  ['Region', 'Product', 'Sales'],
  ['West', 'A', 10],
  ['East', 'B', 20],
  ['West', 'B', 15],
];

test('pivotFields and pivotConfigFromBuckets build an engine config', () => {
  assert.deepEqual(pivotFields(DATA), ['Region', 'Product', 'Sales']);
  assert.deepEqual(pivotFields([]), []);
  const config = pivotConfigFromBuckets({
    rows: [{ field: 'Region' }],
    columns: [{ field: 'Product' }],
    values: [{ field: 'Sales', agg: 'bogus' }],
    filters: [{ field: 'Region', value: 'West' }, { field: 'Product', value: '' }],
  });
  assert.deepEqual(config, {
    rows: ['Region'],
    columns: ['Product'],
    values: [{ field: 'Sales', agg: 'sum' }],
    filters: { Region: 'West' },
  });
});

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  let saveGetter = null;
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
    readRangeData: () => ({ data: DATA.map((r) => [...r]) }),
    renderTable(grid) {
      const table = document.createElement('table');
      for (const row of grid) {
        const tr = document.createElement('tr');
        for (const value of row) {
          const td = document.createElement('td');
          td.textContent = String(value ?? '');
          tr.appendChild(td);
        }
        table.appendChild(tr);
      }
      return table;
    },
    appendSaveButton: (_body, _label, getter) => { saveGetter = getter; },
  };
  installFeaturePanels({ state: { title: 'Report' }, root, api });
  api.readRangeCells = () => DATA.map((r) => [...r]);
  api.selectedRangeLabel = () => 'A1:C4';
  api.appendSaveButton = (_body, _label, getter) => { saveGetter = getter; };
  return { root, api, getSave: () => saveGetter };
}

test('pivot builder assigns fields, previews and saves the config', () => {
  const { root, api, getSave } = makeCtx();
  api.openPivotPanel();
  const panel = root.querySelector('[aria-label="Pivot table builder"]');
  assert.ok(panel);

  const preview = panel.querySelector('.plexisum-pivot-stage');
  assert.ok(preview.querySelector('table'), 'live preview renders a pivot table');

  // Auto-configured fields are shown as removable chips.
  assert.match(panel.querySelector('.plexisum-pivot-builder').textContent, /Region/);
  assert.match(panel.querySelector('.plexisum-pivot-builder').textContent, /Sales/);

  // Change the aggregation of the numeric value.
  const agg = panel.querySelector('[aria-label="Aggregation for Sales"]');
  assert.ok(agg, 'aggregation control rendered for the value field');
  const before = preview.textContent;
  agg.value = 'count';
  agg.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.notEqual(preview.textContent, before, 'changing aggregation redraws the preview');

  // Add a filter field and narrow the data.
  const filterSelect = panel.querySelector('[aria-label="Add field to Filters"]');
  filterSelect.value = 'Product';
  filterSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  const filterInput = panel.querySelector('[aria-label="Filter value for Product"]');
  assert.ok(filterInput);
  filterInput.value = 'B';
  filterInput.dispatchEvent(new window.Event('input', { bubbles: true }));

  const definition = getSave()().definition;
  assert.deepEqual(definition.filters, { Product: 'B' });
  assert.deepEqual(definition.values, [{ field: 'Sales', agg: 'count' }]);
  assert.equal(definition.range, 'A1:C4');
});
