// Regression: the suite command palette (createCommandPalette in
// suite/shared/command-palette.js, wired by wireCommandPalette in
// suite/shell.js) was a remaining suite-shell popover that never registered
// with the shared history-dismiss guard. It is an Escape-dismissible,
// focus-restoring, background-inerting aria-modal dialog opened over the
// suite hash route via Ctrl/Cmd+K, so browser/Android Back navigated the
// route underneath it instead of closing it -- the same defect class fixed
// for the launcher suite-switcher, the standalone app picker / settings
// menu, and the keyboard-shortcuts overlay. Opening now arms the guard with
// the Escape-equivalent close (close(true)); every close path funnels
// through close(), which unregisters. Pick paths hide first but hold the
// guard while the command runs, then release it: a synchronous navigation
// pushes above the marker (app-picker pattern) and a command that opens a
// registered overlay (suite.shortcuts) keeps the shared marker armed.
// Exercised against happy-dom's real history stack; scalar/attribute
// assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 30); });
const KEY = 'suite-command-palette';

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
    '<button id="opener" type="button">Palette</button>' +
    '<div id="suite-command-palette"></div>';

const { createCommandPalette } = await import('../../src/js/suite/shared/command-palette.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const guard = window.__pcxHistoryDismiss;

const root = document.getElementById('suite-command-palette');
const opener = document.getElementById('opener');
const runs = [];
let runBehavior = () => {};
const palette = createCommandPalette({
    root,
    doc: document,
    commands: () => [{ id: 'suite.home', label: 'Go to Suite home', group: 'Navigate' }],
    onRun: (command) => { runs.push(command.id); runBehavior(command); },
});

// Mirror the shipped wiring: both the standalone launcher router and the
// app shell popstate leg consult the shared guard before replaying a route.
let consumedPops = 0;
window.addEventListener('popstate', (event) => {
    if (event?.type === 'popstate' && handleHistoryPop(event)) consumedPops += 1;
});

function openPalette() {
    opener.focus();
    palette.open();
}

function pressEnter() {
    const input = root.querySelector('.suite-palette-input');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
}

test('Back closes the command palette instead of replaying the suite route', async () => {
    assert.ok(guard && typeof guard.has === 'function', 'history-dismiss bridge published for the test window');
    window.history.pushState({ suiteApp: null }, '', '#suite=home');
    openPalette();
    assert.equal(palette.isOpen(), true, 'palette open after open()');
    assert.equal(root.classList.contains('hidden'), false, 'palette revealed');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the palette pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, null, 'marker copies the current route state');
    assert.equal(guard.has(KEY), true, 'guard registered for the command palette');

    window.history.back();
    await tick();

    assert.equal(palette.isOpen(), false, 'Back closed the palette');
    assert.equal(root.classList.contains('hidden'), true, 'palette hidden after Back close');
    assert.equal(consumedPops > 0, true, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(guard.has(KEY), false, 'guard spent after Back dismissal');
});

test('Escape close unregisters and its marker cleanup pop replays no route', async () => {
    openPalette();
    assert.equal(palette.isOpen(), true, 'palette reopened');

    const input = root.querySelector('.suite-palette-input');
    input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(palette.isOpen(), false, 'Escape closes the palette');
    assert.equal(root.classList.contains('hidden'), true, 'palette hidden after Escape');
    await tick();

    assert.equal(guard.has(KEY), false, 'Escape unregistered the guard');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');

    // Guard spent: an ordinary Back falls through unconsumed.
    window.history.pushState({ step: 1 }, '', '/suite');
    window.history.pushState({ step: 2 }, '', '/suite?step=2');
    const consumedBefore = consumedPops;
    window.history.back();
    await tick();
    assert.equal(consumedPops, consumedBefore, 'ordinary Back (palette closed) is not consumed by the guard');
    assert.equal(palette.isOpen(), false, 'palette stays closed');
});

test('a pick that navigates synchronously keeps its route and spends the palette guard', async () => {
    runs.length = 0;
    runBehavior = () => {
        window.history.pushState({ suiteApp: 'plexisum' }, '', '#suite=plexisum');
    };
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    openPalette();
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    pressEnter();
    assert.deepEqual(runs, ['suite.home'], 'pick ran the highlighted command');
    assert.equal(palette.isOpen(), false, 'pick closed the palette');
    assert.equal(guard.has(KEY), false, 'pick released the palette guard after running');
    await tick();
    assert.equal(window.history.state?.suiteApp, 'plexisum',
        'the cleanup pop did not travel back over the synchronous navigation');
    runBehavior = () => {};
});

test('a pick that opens a registered overlay keeps the shared marker armed for it', async () => {
    let overlayDismissed = 0;
    runBehavior = () => {
        guard.register('suite-shortcuts-overlay', () => { overlayDismissed += 1; });
    };
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    openPalette();

    pressEnter();
    assert.equal(palette.isOpen(), false, 'pick closed the palette');
    assert.equal(guard.has(KEY), false, 'palette registration released by the pick');
    assert.equal(guard.has('suite-shortcuts-overlay'), true, 'overlay registration survives the pick');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'one shared marker stays armed for the opened overlay');

    guard.unregister('suite-shortcuts-overlay');
    await tick();
    assert.equal(overlayDismissed, 0, 'plain unregister does not invoke the overlay dismiss callback');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped once the last overlay unregisters');
    runBehavior = () => {};
});

test('palette arms the guard on open, drops it on close, and the router consults popstate only', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/shared/command-palette.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes("registerHistoryDismiss(HISTORY_DISMISS_KEY, () => close(true))"),
        true,
        'revealing the palette registers the Escape-equivalent close(true)',
    );
    assert.equal(
        src.includes('unregisterHistoryDismiss(HISTORY_DISMISS_KEY)'),
        true,
        'the close funnel and the pick release unregister the guard',
    );
    const routerSrc = readFileSync(
        new URL('../../src/js/suite/launcher/router.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        routerSrc.includes("event?.type === 'popstate' && handleHistoryPop(event)"),
        true,
        'standalone router consults the guard on popstate only, so Back reaches this palette',
    );
    // An unguarded pop falls through: handleHistoryPop stays side-effect free
    // for a hashchange-shaped event when no guard is armed.
    assert.equal(handleHistoryPop({ type: 'hashchange' }), false, 'unguarded pop falls through');
});
