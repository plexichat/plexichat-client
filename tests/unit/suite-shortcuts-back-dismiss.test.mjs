// Regression: the suite keyboard-shortcuts overlay (createShortcutOverlay in
// suite/shared/shortcuts.js, wired by wireShortcutsOverlay in suite/shell.js)
// was a remaining suite-shell popover that never registered with the shared
// history-dismiss guard. It is an Escape-dismissible, focus-restoring modal
// dialog opened over the suite hash route (via "?", the suite.shortcuts
// command, the settings-menu "Keyboard shortcuts" item, or the command
// palette footer), so browser/Android Back navigated the route underneath it
// instead of closing it -- the same defect class fixed for the launcher
// suite-switcher and for the standalone app picker / settings menu. Opening
// now arms the guard with the Escape-equivalent close (doClose(true)); every
// close path funnels through doClose(), which unregisters and pops the marker
// without replaying navigation. The paired popstate leg already lives in the
// launcher router, which consults the guard on popstate only.
// Exercised against happy-dom's real history stack; scalar/attribute
// assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => { throw new Error('offline in test'); };

document.body.innerHTML =
    '<button id="opener" type="button">Shortcuts</button>' +
    '<div id="suite-shortcuts-overlay"></div>';

const { createShortcutOverlay } = await import('../../src/js/suite/shared/shortcuts.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const guard = window.__pcxHistoryDismiss;

const root = document.getElementById('suite-shortcuts-overlay');
const opener = document.getElementById('opener');
const overlay = createShortcutOverlay({ root, doc: document });

// Mirror the shipped standalone wiring (launcher router init): the router's
// popstate leg consults the shared guard before replaying the suite route.
let consumedPops = 0;
window.addEventListener('popstate', (event) => {
    if (event?.type === 'popstate' && handleHistoryPop(event)) consumedPops += 1;
});

function openOverlay() {
    opener.focus();
    overlay.open();
}

test('Back closes the shortcuts overlay instead of replaying the suite route', async () => {
    assert.ok(guard && typeof guard.has === 'function', 'history-dismiss bridge published for the test window');
    window.history.pushState({ suiteApp: null }, '', '#suite=home');
    openOverlay();
    assert.equal(overlay.isOpen(), true, 'overlay open after open()');
    assert.equal(root.classList.contains('hidden'), false, 'overlay revealed');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the overlay pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, null, 'marker copies the current route state');
    assert.equal(guard.has('suite-shortcuts-overlay'), true, 'guard registered for the shortcuts overlay');

    window.history.back();
    await tick();

    assert.equal(overlay.isOpen(), false, 'Back closed the overlay');
    assert.equal(root.classList.contains('hidden'), true, 'overlay hidden after Back close');
    assert.equal(consumedPops > 0, true, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(guard.has('suite-shortcuts-overlay'), false, 'guard spent after Back dismissal');
});

test('Escape close unregisters and its marker cleanup pop replays no route', async () => {
    openOverlay();
    assert.equal(overlay.isOpen(), true, 'overlay reopened');

    root.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(overlay.isOpen(), false, 'Escape closes the overlay');
    assert.equal(root.classList.contains('hidden'), true, 'overlay hidden after Escape');
    await tick();

    assert.equal(guard.has('suite-shortcuts-overlay'), false, 'Escape unregistered the guard');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');

    // Guard spent: an ordinary Back falls through unconsumed.
    window.history.pushState({ step: 1 }, '', '/suite');
    window.history.pushState({ step: 2 }, '', '/suite?step=2');
    const consumedBefore = consumedPops;
    window.history.back();
    await tick();
    assert.equal(consumedPops, consumedBefore, 'ordinary Back (overlay closed) is not consumed by the guard');
    assert.equal(overlay.isOpen(), false, 'overlay stays closed');
});

test('overlay arms the guard on open, drops it on close, and the router consults popstate only', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/shared/shortcuts.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes("registerHistoryDismiss('suite-shortcuts-overlay', () => doClose(true))"),
        true,
        'revealing the overlay registers the Escape-equivalent doClose(true)',
    );
    assert.equal(
        src.includes("unregisterHistoryDismiss('suite-shortcuts-overlay')"),
        true,
        'the doClose funnel unregisters the guard',
    );
    const routerSrc = readFileSync(
        new URL('../../src/js/suite/launcher/router.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        routerSrc.includes("event?.type === 'popstate' && handleHistoryPop(event)"),
        true,
        'standalone router consults the guard on popstate only, so Back reaches this overlay',
    );
    // An unguarded pop falls through: handleHistoryPop stays side-effect free
    // for a hashchange-shaped event when no guard is armed.
    assert.equal(handleHistoryPop({ type: 'hashchange' }), false, 'unguarded pop falls through');
});
