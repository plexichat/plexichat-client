import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { installRender } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/render.js'
);

/** Render only the grid markup; stub out side work outside buildGrid. */
function renderLocalGrid() {
    const gridWrap = document.createElement('div');
    const api = {};
    const ctx = {
        handle: {},
        state: {
            activeSheetId: '1',
            cells: new Map(),
            sheets: [],
            selected: { row: 0, column: 0 },
            anchor: { row: 0, column: 0 },
            dirty: false,
        },
        runtime: {},
        cellEls: new Map(),
        banner: {},
        title: {},
        address: {},
        input: {},
        sheetTabs: {},
        gridWrap,
        api,
        live: { selectedKeys: new Set(), fillTargetKeys: new Set() },
    };
    installRender(ctx);
    api.ensureFillHandle = () => {};
    api.paintAll = () => {};
    api.selectCell = () => {};
    api.buildGrid();
    return gridWrap.querySelector('table');
}

/** Scalar/boolean probe: does the rendered table expose an accessible name? */
function tableIsNamed(table) {
    if (!table) return false;
    const label = (table.getAttribute('aria-label') || '').trim();
    const labelledBy = (table.getAttribute('aria-labelledby') || '').trim();
    const caption = (table.querySelector('caption')?.textContent || '').trim();
    return Boolean(label || labelledBy || caption);
}

test('local viewer grid table has an accessible name', () => {
    const table = renderLocalGrid();
    assert.ok(Boolean(table), 'the local viewer must render a table');
    assert.ok(
        tableIsNamed(table),
        'the local viewer grid table must expose an accessible name (aria-label, aria-labelledby, or caption)',
    );
});
