// The formula-error tooltip was wired only to mouseover/focusin on cells, but
// the Plexisum grid is a single tab stop: arrow-key selection moves the selected
// cell without ever focusing a <td>. Expose showSelected() so the selection
// handler can surface the error tooltip for the keyboard-selected cell.
// Assertions are boolean/scalar checks — no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.innerWidth = 1200;
globalThis.innerHeight = 800;

const { attachFormulaErrorTooltips } = await import(
    '../../src/js/suite/apps/plexisum/formula-engine/error-explain.js'
);

const cleanups = new Set();
afterEach(() => {
    cleanups.forEach((fn) => fn());
    cleanups.clear();
    document.body.innerHTML = '';
});

function makeGrid() {
    const grid = document.createElement('div');
    const bad = document.createElement('div');
    bad.dataset.cell = '0';
    const good = document.createElement('div');
    good.dataset.cell = '1';
    grid.append(bad, good);
    document.body.appendChild(grid);
    const cells = new Map([
        [0, { value_type: 'formula', formula: 'A1/B1', computed: { error: '#DIV/0!' } }],
        [1, { value_type: 'number', value: 5 }],
    ]);
    return { grid, bad, good, cells };
}

function tipText() {
    const tip = document.querySelector('.plexisum-formula-error-tooltip');
    return tip ? tip.textContent : '';
}

test('the disposer exposes a callable showSelected hook', () => {
    const { grid, cells } = makeGrid();
    const dispose = attachFormulaErrorTooltips(grid, { cells });
    cleanups.add(dispose);
    assert.equal(typeof dispose.showSelected, 'function');
});

test('showSelected surfaces the tooltip for a selected error cell via .is-selected', () => {
    const { grid, bad, cells } = makeGrid();
    bad.classList.add('is-selected');
    const dispose = attachFormulaErrorTooltips(grid, { cells });
    cleanups.add(dispose);

    dispose.showSelected();
    assert.match(tipText(), /Division by zero/, 'keyboard-selected error cell explains itself');
});

test('showSelected honours an injected selected-cell key and hides for healthy cells', () => {
    const { grid, cells } = makeGrid();
    let selectedKey = 1;
    const dispose = attachFormulaErrorTooltips(grid, {
        cells,
        getSelectedCell: () => selectedKey,
    });
    cleanups.add(dispose);

    dispose.showSelected();
    assert.equal(tipText(), '', 'a healthy selected cell shows nothing');

    selectedKey = 0;
    dispose.showSelected();
    assert.match(tipText(), /Division by zero/, 'moving selection onto the error cell shows the tooltip');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(tipText(), '', 'Escape still dismisses a selection-shown tooltip');
});
