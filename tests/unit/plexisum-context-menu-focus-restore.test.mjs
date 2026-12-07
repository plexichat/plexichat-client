// A11Y regression: the PlexiSum grid context menu is a role="menu" whose
// menuitems are removed from the DOM on dismissal. Escape (and menuitem
// activation) previously dropped keyboard focus to <body> because the focused
// menuitem was detached without handing focus back to the invoking control.
// Scalar identity/attribute assertions only; no happy-dom DOM deep-diff.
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
        canEdit: true, readOnlyRanges: [], workbookId: 'w1', revision: 3,
        undoStack: [], redoStack: [], pendingOps: [],
        formulaRuntime: { engine: { functionRegistry: new Map(), namedRanges: {} } },
    };
    const root = document.createElement('div');
    const gridHost = document.createElement('div');
    gridHost.className = 'plexisum-grid-host';
    gridHost.getBoundingClientRect = () => ({ left: 100, top: 50 });
    root.appendChild(gridHost);
    const button = () => document.createElement('button');
    const api = {
        cellKey: (r, c) => r * 16384 + c,
        setStatus() {}, syncFormatButtons() {},
        applyCellValues() {}, enqueueCellOp() {},
        openFormatRulesPanel() {}, flushPendingOps: async () => true,
    };
    installEditing({
        state, root, api, live: {},
        undoBtn: button(), redoBtn: button(), boldBtn: button(), italicBtn: button(),
        underlineBtn: button(), fontSize: document.createElement('select'),
        textColor: document.createElement('input'), fillColor: document.createElement('input'),
        alignLeft: button(), alignCenter: button(), alignRight: button(),
    });
    api.enqueueCellOp = () => {};
    api.flushPendingOps = async () => true;
    return { api };
}

function menuButton(label) {
    const menu = document.querySelector('.plexisum-context-menu');
    return Array.from(menu.querySelectorAll('[role="menuitem"]'))
        .find((button) => button.textContent.startsWith(label));
}

function keyOnMenu(key) {
    document.querySelector('.plexisum-context-menu')
        .dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

test('Escape dismissal returns focus to the invoking control', () => {
    const h = makeHarness();
    const invoker = document.createElement('button');
    invoker.textContent = 'Grid cell';
    document.body.appendChild(invoker);
    invoker.focus();
    assert.ok(document.activeElement === invoker, 'invoker focused before opening the menu');

    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'First', action: () => {} },
        { label: 'Second', action: () => {} },
    ]);
    assert.ok(document.querySelector('.plexisum-context-menu'), 'menu opened');
    assert.ok(document.activeElement === menuButton('First'), 'focus moved into the menu on open');

    keyOnMenu('Escape');
    assert.equal(document.querySelector('.plexisum-context-menu'), null, 'menu dismissed on Escape');
    assert.ok(document.activeElement === invoker, 'focus restored to the invoking control');
});

test('activating a menuitem returns focus to the invoking control', () => {
    const h = makeHarness();
    let called = false;
    const invoker = document.createElement('button');
    invoker.textContent = 'Grid cell';
    document.body.appendChild(invoker);
    invoker.focus();

    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'Copy', action: () => { called = true; } },
    ]);
    menuButton('Copy').click();
    assert.equal(called, true, 'menuitem action invoked');
    assert.equal(document.querySelector('.plexisum-context-menu'), null, 'menu closed after activation');
    assert.ok(document.activeElement === invoker, 'focus restored to the invoking control');
});
