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
  parseFreezeInput,
  parseHideSpec,
  applyFreeze,
  installViewPanels,
} = await import('../../src/js/suite/apps/plexisum/workspace/panels-views.js');

test('parseFreezeInput clamps and validates counts', () => {
  assert.deepEqual(parseFreezeInput('2', '3'), { rows: 2, columns: 3 });
  assert.deepEqual(parseFreezeInput('', ''), { rows: 0, columns: 0 });
  assert.deepEqual(parseFreezeInput('99999999', '1'), { rows: 1000000, columns: 1 });
  assert.ok(parseFreezeInput('-1', '0').error);
  assert.ok(parseFreezeInput('abc', '0').error);
});

test('parseHideSpec expands numbers and ranges to 0-based indices', () => {
  assert.deepEqual(parseHideSpec('3, 5-7'), { indices: [2, 4, 5, 6] });
  assert.deepEqual(parseHideSpec('1'), { indices: [0] });
  assert.ok(parseHideSpec('0').error);
  assert.ok(parseHideSpec('7-5').error);
  assert.ok(parseHideSpec('').error);
});

test('applyFreeze persists the change and normalises the response shape', async () => {
  const calls = [];
  const ctx = {
    state: { workbookId: '1', activeSheetId: 's1', freeze: { freeze_rows: 0, freeze_columns: 0 } },
    api: { loadViewport: async () => {}, setStatus: () => {} },
  };
  const ok = await applyFreeze(ctx, 2, 1, {
    setFreeze: async (...args) => { calls.push(args); return { freeze_rows: 2, freeze_columns: 1 }; },
  });
  assert.equal(ok, true);
  assert.deepEqual(calls[0], ['1', 's1', 2, 1]);
  assert.deepEqual(ctx.state.freeze, { freeze_rows: 2, freeze_columns: 1 });
});

function makeCtx() {
  const root = document.createElement('div');
  document.body.appendChild(root);
  const widths = [];
  const api = {
    makePanel(title) {
      const panel = document.createElement('div');
      panel.setAttribute('aria-label', title);
      const body = document.createElement('div');
      panel.appendChild(body);
      root.appendChild(panel);
      return { panel, body };
    },
    setStatus: () => {},
    loadViewport: async () => {},
  };
  const state = {
    workbookId: '1', activeSheetId: 's1', canEdit: true,
    freeze: { freeze_rows: 1, freeze_columns: 0 },
    hiddenRows: new Set(), hiddenColumns: new Set(),
    univerHandle: { setColumnWidths: (entries) => widths.push(entries) },
  };
  installViewPanels({ root, api, state });
  // Override the installed bridge so the panel drives a local stub.
  api.applyFreeze = async (rows, columns) => { api.freezeArgs = [rows, columns]; };
  return { root, api, state, widths };
}

test('view controls panel applies freeze and hides rows/columns', async () => {
  const { root, api, state, widths } = makeCtx();
  api.openViewControlsPanel();
  const panel = root.querySelector('[aria-label="View controls"]');
  assert.ok(panel, 'panel rendered');

  panel.querySelector('.vc-freeze-rows').value = '3';
  panel.querySelector('.vc-freeze-columns').value = '2';
  panel.querySelector('.vc-freeze-apply').click();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(api.freezeArgs, [3, 2]);

  panel.querySelector('.vc-hide-rows').value = '2, 4-5';
  panel.querySelector('.vc-hide-rows-btn').click();
  assert.deepEqual(Array.from(state.hiddenRows).sort(), [1, 3, 4]);
  assert.match(panel.querySelector('.vc-hidden-list').textContent, /Hidden rows: 2, 4, 5/);

  panel.querySelector('.vc-hide-columns').value = 'B';
  panel.querySelector('.vc-hide-columns-btn').click();
  assert.equal(state.hiddenColumns.has(1), true, 'B is column index 1');
  assert.deepEqual(widths.at(-1), [{ column: 1, width: 0 }], 'column hidden via renderer bridge');

  panel.querySelector('.vc-show-all').click();
  assert.equal(state.hiddenRows.size, 0);
  assert.equal(state.hiddenColumns.size, 0);
  assert.deepEqual(widths.at(-1), [{ column: 1, width: 80 }], 'column width restored');
});

test('freeze and hide controls are reachable from the sheet menu', () => {
  const items = [];
  const ctxApi = { openContextMenu: (_event, list) => items.push(...list) };
  installViewPanels({
    root: document.createElement('div'),
    api: ctxApi,
    state: { sheets: [{ id: 1, name: 'A' }], canEdit: true },
  });
  ctxApi.openSheetMenu({ preventDefault() {} }, { id: 1, name: 'A' });
  const entry = items.find((item) => item.label === 'Freeze & hide…');
  assert.ok(entry, 'sheet menu exposes view controls');
});
