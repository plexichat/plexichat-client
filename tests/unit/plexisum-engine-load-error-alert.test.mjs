/**
 * UX-1r2 regression: PlexiSum auto-mounts the spreadsheet engine after the
 * first viewport seeds data. When that initial load fails, grid.js replaces
 * the grid host with a retry panel. The panel used to be a plain <div> --
 * visible text plus a Retry button but no role=alert -- so assistive tech
 * never learned the load had failed. Scalar/attribute assertions only; no
 * happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
window.showToast = () => {};
window.renderSpinner = () => document.createElement('div');

const { installGrid } = await import('../../src/js/suite/apps/plexisum/workspace/grid.js');

function makeHarness() {
    const state = {
        cells: new Map(), rowCount: 5, columnCount: 5, filters: [],
        selectedRow: 0, selectedColumn: 0, serverRowCount: 0, revision: 0,
        busy: false, canEdit: true,
        columnWidths: new Map(), rowHeights: new Map(), sheetColors: new Map(),
    };
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        selectCell: () => {},
        setBusy: () => {},
        setStatus: () => {},
    };
    const gridHostEl = document.createElement('div');
    const element = () => document.createElement('div');
    installGrid({
        state, api, root: element(), gridHostEl,
        revision: element(), formulaBar: element(), columnHeaders: element(),
        sheetTabs: element(), statusEl: element(), gridLoading: element(), live: {},
    });
    return { api, gridHostEl };
}

test('a failed initial engine load renders an announced, keyboard-recoverable retry panel', async () => {
    const { api, gridHostEl } = makeHarness();
    // Force a deterministic engine-load failure without pulling in Univer.
    api.stateToViewport = () => { throw new Error('engine load failed'); };
    const originalError = console.error;
    console.error = () => {};
    try {
        await api.mountUniver();
    } finally {
        console.error = originalError;
    }

    const panel = gridHostEl.firstElementChild;
    assert.ok(panel, 'a retry panel replaces the failed grid surface');
    assert.equal(
        panel.getAttribute('role'), 'alert',
        'the failed initial load is announced as an alert, not purely visual',
    );
    assert.equal(
        String(panel.textContent).includes('engine load failed'), true,
        'the panel explains that the load failed',
    );
    const retry = panel.querySelector('button');
    assert.ok(retry, 'a retry action is present');
    assert.equal(retry.tagName, 'BUTTON', 'retry is a native, keyboard-reachable button');
    assert.equal(retry.type, 'button');
    assert.equal(String(retry.textContent).includes('Retry'), true);
});
