// A11Y regression: the PlexiSum edit-history popover is mounted with a
// focusable Close button and focusable restore entries. Dismissing it removed
// the focused node and dropped keyboard focus to <body> with no restoration
// to the toolbar control that opened it. Scalar/attribute assertions only;
// no happy-dom DOM deep-diff.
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
    document.body.appendChild(root);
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
    return { api, state };
}

function historyBtn() {
    const trigger = document.createElement('button');
    trigger.textContent = 'History';
    document.body.appendChild(trigger);
    trigger.focus();
    return trigger;
}

function panelClose() {
    return document.querySelector('.plexisum-history-panel .plexisum-panel-close');
}

test('Close button dismisses the history popover and restores focus to its opener', () => {
    const h = makeHarness();
    const trigger = historyBtn();
    h.api.openHistoryPanel();
    assert.ok(document.querySelector('.plexisum-history-panel'), 'history popover is mounted');
    const close = panelClose();
    close.focus();
    assert.equal(document.activeElement === close, true, 'close button holds focus before dismissal');

    close.click();

    assert.equal(document.querySelector('.plexisum-history-panel'), null, 'popover node is removed');
    assert.equal(document.activeElement === trigger, true, 'focus returns to the history toolbar control');
    trigger.remove();
});

test('re-open from inside the popover keeps the original opener', () => {
    const h = makeHarness();
    const trigger = historyBtn();
    h.api.openHistoryPanel();
    panelClose().focus();
    h.api.openHistoryPanel();
    assert.ok(panelClose(), 're-opened popover has a close button');
    panelClose().focus();
    panelClose().click();
    assert.equal(document.querySelector('.plexisum-history-panel'), null, 're-opened popover is dismissed');
    assert.equal(document.activeElement === trigger, true, 'focus still returns to the original opener');
    trigger.remove();
});

test('no restoration when the opener is no longer connected', () => {
    const h = makeHarness();
    const trigger = historyBtn();
    h.api.openHistoryPanel();
    trigger.remove();
    const close = panelClose();
    close.focus();
    close.click();
    assert.equal(document.querySelector('.plexisum-history-panel'), null, 'popover still closes');
    assert.equal(document.activeElement !== trigger, true, 'detached opener is not focused');
});

test('history popover exposes focusable Close and restore entries', () => {
    const h = makeHarness();
    h.state.undoStack.push({ id: 'u1', forward: [{}], inverse: [{}] });
    const trigger = historyBtn();
    h.api.openHistoryPanel();
    const panel = document.querySelector('.plexisum-history-panel');
    assert.equal(panel.getAttribute('role'), 'dialog', 'popover is a labelled dialog');
    assert.equal(panelClose().tagName, 'BUTTON', 'Close control is focusable');
    assert.ok(panelClose().getAttribute('aria-label'), 'Close control is named');
    const items = panel.querySelectorAll('.plexisum-history-item');
    assert.equal(items.length, 1, 'one history entry rendered');
    assert.equal(items[0].tagName, 'BUTTON', 'history entries are focusable buttons');
    h.api.closeHistoryPanel();
    trigger.remove();
});
