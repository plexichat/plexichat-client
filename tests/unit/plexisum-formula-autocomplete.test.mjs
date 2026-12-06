import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
                    ['AVERAGE', () => 0], ['IF', () => 0],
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
    return { state, root, bar, input, api };
}

function typeFormula(h, text, caret = text.length) {
    h.input.value = text;
    if (typeof h.input.setSelectionRange === 'function') h.input.setSelectionRange(caret, caret);
    h.input.dispatchEvent(new window.Event('input', { bubbles: true }));
}

function keydown(h, key) {
    h.input.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

test('suggestions are sourced from the engine function registry', () => {
    const h = makeHarness();
    const result = h.api.formulaSuggestions('=SU', 3);
    assert.deepEqual(result.matches.map((m) => m.name), ['SUM', 'SUMIF', 'SUMPRODUCT']);
    assert.ok(result.matches.every((m) => m.kind === 'function'));
});

test('non-formula text produces no suggestions', () => {
    const h = makeHarness();
    assert.deepEqual(h.api.formulaSuggestions('hello', 5).matches, []);
    assert.deepEqual(h.api.formulaSuggestions('', 0).matches, []);
});

test('rendering builds an accessible listbox with options', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    const list = h.root.querySelector('.plexisum-formula-suggest');
    assert.ok(list, 'suggestion dropdown should be rendered');
    assert.equal(list.getAttribute('role'), 'listbox');
    assert.equal(list.querySelectorAll('[role="option"]').length, 3);
    assert.equal(h.input.getAttribute('aria-activedescendant'), 'plexisum-formula-suggest-0');
});

test('arrow keys move the active option and Enter applies it', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    assert.equal(h.api.formulaSuggestionOpen(), true);
    keydown(h, 'ArrowDown');
    assert.equal(h.input.getAttribute('aria-activedescendant'), 'plexisum-formula-suggest-1');
    keydown(h, 'Enter');
    assert.equal(h.input.value, '=SUMIF(');
    assert.equal(h.api.formulaSuggestionOpen(), false);
});

test('named ranges are suggested without an opening parenthesis', () => {
    const h = makeHarness();
    typeFormula(h, '=TO');
    keydown(h, 'Enter');
    assert.equal(h.input.value, '=TOTAL');
});

test('Escape dismisses the suggestion list', () => {
    const h = makeHarness();
    typeFormula(h, '=SU');
    keydown(h, 'Escape');
    assert.equal(h.api.formulaSuggestionOpen(), false);
    assert.equal(h.root.querySelector('.plexisum-formula-suggest'), null);
});

test('the implementation reads the existing engine registry', () => {
    const source = fs.readFileSync(new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url), 'utf8');
    assert.match(source, /engine\.functionRegistry/);
    assert.match(source, /function formulaSuggestions\(/);
    assert.match(source, /installFormulaAutocomplete\(\);/);
});
