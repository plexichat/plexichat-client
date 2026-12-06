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

const { CHART_WIZARD_STEPS, installFeaturePanels } =
  await import('../../src/js/suite/apps/plexisum/workspace/panels-features.js');

const DATA = [
  ['Month', 'Sales'],
  ['Jan', 10],
  ['Feb', 20],
  ['Mar', 15],
];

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
    readRangeCells: () => DATA.map((r) => [...r]),
    selectedRangeLabel: () => 'A1:B4',
    appendSaveButton: (_body, _label, getter) => { saveGetter = getter; },
  };
  installFeaturePanels({ state: { title: 'Report' }, root, api });
  // The installed reader needs parseRangeBounds/cell state; supply simple data.
  api.readRangeCells = () => DATA.map((r) => [...r]);
  api.selectedRangeLabel = () => 'A1:B4';
  api.appendSaveButton = (_body, _label, getter) => { saveGetter = getter; };
  return { root, api, getSave: () => saveGetter };
}

test('chart wizard declares three steps', () => {
  assert.deepEqual(CHART_WIZARD_STEPS, ['Data', 'Style', 'Preview']);
});

test('chart wizard navigates steps and keeps the preview live', () => {
  const { root, api, getSave } = makeCtx();
  api.openChartPanel();
  const panel = root.querySelector('[aria-label="Chart wizard"]');
  assert.ok(panel);

  const preview = panel.querySelector('.plexisum-wizard-preview');
  const initial = preview.innerHTML;
  assert.match(initial, /<svg/, 'live preview renders a chart from data');

  const next = () => panel.querySelector('[aria-label="Next wizard step"]').click();
  const back = () => panel.querySelector('[aria-label="Previous wizard step"]').click();

  assert.equal(panel.querySelector('[aria-label="Previous wizard step"]').disabled, true);
  next();
  const activeChip = () => panel.querySelector('.plexisum-wizard-step-chip.is-active');
  assert.equal(panel.querySelectorAll('.plexisum-wizard-step-chip.is-active').length, 1);
  assert.match(activeChip().textContent, /Style/);

  const typeSel = panel.querySelector('[aria-label="Chart type"]');
  typeSel.value = 'line';
  typeSel.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.notEqual(preview.innerHTML, initial, 'changing the type redraws the preview');

  next();
  assert.equal(panel.querySelector('[aria-label="Next wizard step"]').disabled, true);
  assert.match(panel.querySelector('.plexisum-wizard-step').textContent, /A1:B4/);

  back();
  assert.match(activeChip().textContent, /Style/);
  const definition = getSave()().definition;
  assert.equal(definition.type, 'line');
  assert.equal(definition.range, 'A1:B4');
  assert.equal(definition.title, 'Report');
});
