// Regression: the PlexiSum grid context menu (openContextMenu in
// suite/apps/plexisum/workspace/editing.js) was a follow-up candidate noted
// after the workspace export dropdown fix: a role="menu" opened over the
// suite route that never registered with the shared history-dismiss guard,
// so browser/Android Back navigated the route underneath it instead of
// closing it -- the same defect class fixed for the suite-switcher, app
// picker, settings menu, shortcuts overlay, command palette, and the
// export dropdown. Opening now arms the guard with the Escape-equivalent
// close (closeContextMenu(true), focus back to the invoker); every close
// path funnels through closeContextMenu(), which unregisters. Reopening
// swaps the menu under the same singleton key with the guard held, and
// menuitem picks hide first but hold the guard while the action runs,
// then release it in a finally: a synchronous navigation pushes above
// the marker (app-picker pattern) and a throwing action cannot strand
// the guard. Exercised against happy-dom's real history stack;
// scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const KEY = 'plexisum-context-menu';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 60); });

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => { throw new Error('offline in test'); };
window.showToast = () => {};

const { installEditing } = await import('../../src/js/suite/apps/plexisum/workspace/editing.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const guard = window.__pcxHistoryDismiss;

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
        openFormatRulesPanel() {},
        flushPendingOps: async () => true,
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

// Mirror the shipped wiring: both the standalone launcher router and the
// app shell popstate leg consult the shared guard before replaying a route.
let consumedPops = 0;
window.addEventListener('popstate', (event) => {
    if (event?.type === 'popstate' && handleHistoryPop(event)) consumedPops += 1;
});

function menuEl() {
    return document.querySelector('.plexisum-context-menu');
}

function menuButton(label) {
    return Array.from(menuEl().querySelectorAll('[role="menuitem"]'))
        .find((button) => button.textContent.startsWith(label));
}

function focusInvoker(label) {
    const invoker = document.createElement('button');
    invoker.textContent = label;
    document.body.appendChild(invoker);
    invoker.focus();
    return invoker;
}

test('Back closes the PlexiSum context menu instead of replaying the suite route', async () => {
    const h = makeHarness();
    const invoker = focusInvoker('Grid cell');
    window.history.pushState({ suiteApp: null }, '', '#suite=home');

    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'First', action: () => {} },
        { label: 'Second', action: () => {} },
    ]);
    assert.ok(menuEl(), 'menu open after openContextMenu');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the menu pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, null, 'marker copies the current route state');
    assert.equal(guard.has(KEY), true, 'guard registered for the context menu');
    assert.ok(document.activeElement === menuButton('First'), 'focus moved into the menu on open');

    window.history.back();
    await tick();

    assert.equal(menuEl(), null, 'Back closed the context menu');
    assert.ok(document.activeElement === invoker, 'Back returned focus to the invoker like Escape');
    assert.equal(consumedPops > 0, true, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(guard.has(KEY), false, 'guard spent after Back dismissal');
});

test('Escape close unregisters and its marker cleanup pop replays no route', async () => {
    const h = makeHarness();
    focusInvoker('Grid cell');
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'First', action: () => {} },
    ]);
    assert.ok(menuEl(), 'menu reopened');

    menuEl().dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(menuEl(), null, 'Escape closes the menu');
    await tick();

    assert.equal(guard.has(KEY), false, 'Escape unregistered the guard');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');

    // Guard spent: an ordinary Back falls through unconsumed.
    window.history.pushState({ step: 1 }, '', '/suite');
    window.history.pushState({ step: 2 }, '', '/suite?step=2');
    const consumedBefore = consumedPops;
    window.history.back();
    await tick();
    assert.equal(consumedPops, consumedBefore, 'ordinary Back (menu closed) is not consumed by the guard');
    assert.equal(menuEl(), null, 'menu stays closed');
});

test('a pick that navigates synchronously keeps its route and spends the guard', async () => {
    const h = makeHarness();
    focusInvoker('Grid cell');
    let navigated = false;
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        {
            label: 'Go',
            action: () => {
                navigated = true;
                window.history.pushState({ suiteApp: 'plexisum' }, '', '#suite=plexisum');
            },
        },
    ]);
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    menuButton('Go').click();
    assert.equal(navigated, true, 'pick ran the menuitem action');
    assert.equal(menuEl(), null, 'pick closed the menu');
    assert.equal(guard.has(KEY), false, 'pick released the guard after running the action');
    await tick();
    assert.equal(window.history.state?.suiteApp, 'plexisum',
        'the cleanup pop did not travel back over the synchronous navigation');
});

test('a pick whose action throws still releases the guard', async () => {
    const h = makeHarness();
    focusInvoker('Grid cell');
    let ran = false;
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        {
            label: 'Boom',
            action: () => { ran = true; throw new Error('action boom'); },
        },
    ]);
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    try {
        menuButton('Boom').click();
    } catch {
        // Listener errors may propagate out of dispatch in some DOMs.
    }
    assert.equal(ran, true, 'pick reached the menuitem action');
    assert.equal(menuEl(), null, 'throwing pick still closed the menu');
    assert.equal(guard.has(KEY), false, 'finally released the guard despite the throw');
    await tick();
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped after the throwing pick');
});

test('reopening swaps the menu under the same key without a second marker', async () => {
    const h = makeHarness();
    focusInvoker('Grid cell');
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    h.api.openContextMenu({ clientX: 10, clientY: 10 }, [
        { label: 'Old', action: () => {} },
    ]);
    const firstToken = window.history.state?.[MARKER];
    assert.notEqual(firstToken, undefined, 'first open pushed a marker entry');

    h.api.openContextMenu({ clientX: 20, clientY: 20 }, [
        { label: 'New', action: () => {} },
    ]);
    assert.ok(menuButton('New'), 'reopen replaced the menu items');
    assert.equal(window.history.state?.[MARKER], firstToken,
        'reopen held the guard across the swap instead of pushing a second marker');
    assert.equal(guard.has(KEY), true, 'guard still armed after reopen');

    h.api.closeContextMenu();
    assert.equal(menuEl(), null, 'programmatic close dismisses the reopened menu');
    assert.equal(guard.has(KEY), false, 'programmatic close unregisters the guard');
    await tick();
});

test('context menu arms the guard on open, drops it on close, and the router consults popstate only', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/apps/plexisum/workspace/editing.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes('registerHistoryDismiss(HISTORY_DISMISS_KEY, () => closeContextMenu(true))'),
        true,
        'revealing the menu registers the Escape-equivalent closeContextMenu(true)',
    );
    assert.equal(
        src.includes('if (releaseGuard) unregisterHistoryDismiss(HISTORY_DISMISS_KEY)'),
        true,
        'the closeContextMenu funnel unregisters the guard',
    );
    assert.equal(
        src.includes("closeContextMenu(true, { releaseGuard: false })"),
        true,
        'reopen and menuitem picks hold the guard across their swap/action',
    );
    const routerSrc = readFileSync(
        new URL('../../src/js/suite/launcher/router.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        routerSrc.includes("handleHistoryPop(event)"),
        true,
        'standalone router consults the guard on popstate, so Back reaches this menu',
    );
    // An unguarded pop falls through: handleHistoryPop stays side-effect free
    // for a hashchange-shaped event when no guard is armed.
    assert.equal(handleHistoryPop({ type: 'hashchange' }), false, 'unguarded pop falls through');
});
