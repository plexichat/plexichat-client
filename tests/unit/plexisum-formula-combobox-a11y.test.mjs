// Regression: the PlexiSum formula bar rendered an autocomplete listbox with
// role=option / aria-selected rows and set aria-activedescendant on the input,
// but the input itself was never declared a combobox: no role=combobox,
// aria-expanded, aria-controls or aria-autocomplete. Screen-reader users got no
// announcement that the focused field owned a suggestion popup. This pins the
// full combobox/listbox contract on the formula autocomplete surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
window.showToast = () => {};

const { installEditing } = await import('../../src/js/suite/apps/plexisum/workspace/editing.js');

function makeHarness() {
    const state = {
        cells: new Map(),
        selectedRow: 0, selectedColumn: 0,
        selectedRange: { startRow: 0, startColumn: 0, endRow: 0, endColumn: 0 },
        canEdit: true, readOnlyRanges: [], workbookId: 'w1',
        revision: 1, undoStack: [], redoStack: [], pendingOps: [],
        formulaRuntime: {
            engine: {
                functionRegistry: new Map([
                    ['SUM', () => 0], ['SUMIF', () => 0], ['SUMPRODUCT', () => 0],
                    ['AVERAGE', () => 0],
                ]),
                namedRanges: { TOTAL: 'A1:A5' },
            },
        },
    };
    const root = document.createElement('div');
    const bar = document.createElement('div');
    bar.className = 'plexisum-formula-bar';
    const input = document.createElement('input');
    input.className = 'plexisum-formula-input';
    bar.appendChild(input);
    root.appendChild(bar);
    const button = () => document.createElement('button');
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        setStatus() {},
        syncFormatButtons() {},
    };
    const ctx = {
        state, root, api, live: {},
        undoBtn: button(), redoBtn: button(), boldBtn: button(), italicBtn: button(),
        underlineBtn: button(), fontSize: document.createElement('select'),
        textColor: document.createElement('input'), fillColor: document.createElement('input'),
        alignLeft: button(), alignCenter: button(), alignRight: button(),
    };
    installEditing(ctx);
    return { root, bar, input, api };
}

function typeFormula(h, text, caret = text.length) {
    h.input.value = text;
    if (typeof h.input.setSelectionRange === 'function') h.input.setSelectionRange(caret, caret);
    h.input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function keydown(h, key) {
    h.input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function optionsOf(root) {
    const list = root.querySelector('.plexisum-formula-suggest');
    return list ? Array.from(list.querySelectorAll('[role="option"]')) : [];
}

test('the formula bar is a combobox even before suggestions open', () => {
    const h = makeHarness();
    assert.equal(h.input.getAttribute('role'), 'combobox');
    assert.equal(h.input.getAttribute('aria-autocomplete'), 'list');
    assert.equal(h.input.getAttribute('aria-expanded'), 'false');
});

test('opening suggestions links the combobox to its listbox and its options', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    const list = h.root.querySelector('.plexisum-formula-suggest');
    assert.ok(list, 'the suggestion listbox is rendered');
    assert.equal(list.getAttribute('role'), 'listbox');
    assert.ok(list.id, 'the listbox has a stable id');
    assert.equal(h.input.getAttribute('role'), 'combobox', 'the focused input is a combobox');
    assert.equal(h.input.getAttribute('aria-autocomplete'), 'list');
    assert.equal(h.input.getAttribute('aria-expanded'), 'true', 'the popup is announced open');
    assert.equal(h.input.getAttribute('aria-controls'), list.id,
        'aria-controls points at the listbox the combobox controls');

    const options = optionsOf(h.root);
    assert.equal(options.length, 3);
    for (const option of options) {
        assert.ok(['true', 'false'].includes(option.getAttribute('aria-selected')),
            'each role=option reports an explicit aria-selected state');
    }
    assert.equal(options[0].getAttribute('aria-selected'), 'true');
    assert.equal(h.input.getAttribute('aria-activedescendant'), options[0].id,
        'aria-activedescendant starts on the highlighted option');
});

test('arrow navigation moves aria-activedescendant and aria-selected together', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    const before = optionsOf(h.root);
    assert.equal(h.input.getAttribute('aria-activedescendant'), before[0].id);

    keydown(h, 'ArrowDown');
    const after = optionsOf(h.root);
    assert.equal(after[0].getAttribute('aria-selected'), 'false');
    assert.equal(after[1].getAttribute('aria-selected'), 'true');
    assert.equal(h.input.getAttribute('aria-activedescendant'), after[1].id,
        'aria-activedescendant follows the arrow-key highlight');
});

test('dismissing suggestions collapses the combobox and clears active state', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    assert.equal(h.input.getAttribute('aria-expanded'), 'true');
    assert.ok(h.input.hasAttribute('aria-controls'));

    keydown(h, 'Escape');
    assert.equal(h.input.getAttribute('aria-expanded'), 'false', 'aria-expanded reflects the closed popup');
    assert.equal(h.input.hasAttribute('aria-activedescendant'), false,
        'no active option is announced once the popup is gone');
    assert.equal(h.input.hasAttribute('aria-controls'), false,
        'no dangling reference to the detached listbox remains');
    assert.equal(optionsOf(h.root).length, 0);
});
