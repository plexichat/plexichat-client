// Regression: the PlexiSuite app switcher (#plexisuite-switcher-btn ->
// renderSwitcher/closeSwitcher) was the remaining trigger popover that never
// registered with the shared history-dismiss guard. Both host surfaces are
// affected: on the standalone suite page the router popstate handler
// (handleHashChange) never consulted the guard, so Back replayed the suite
// hash route underneath the open switcher; on the embedded chat page the app
// shell listener already consulted it, but nothing was registered to consume
// the press. Opening now arms the guard (Back runs closeSwitcher, restoring
// focus like Escape) and every close path funnels through closeSwitcher(),
// which unregisters and pops the marker without replaying navigation. The
// router consults the guard on popstate only: a hashchange is a real route
// traversal (the marker copies the current URL, so it never fires one) and
// must keep routing.
//
// Exercised against happy-dom's real history stack; scalar/attribute
// assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { Window } from 'happy-dom';

// The launcher graph pulls side-effect CSS imports (bundler-only); stub them
// (and extensionless specifiers) the same way the other suite tests do.
register(new URL('./extensionless-imports.mjs', import.meta.url));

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
    '<button id="plexisuite-home-btn" type="button">Suite</button>' +
    '<button id="plexisuite-switcher-btn" type="button" aria-expanded="false" aria-controls="plexisuite-switcher">Apps</button>' +
    '<div id="plexisuite-switcher" class="hidden" role="menu"></div>' +
    '<div id="plexisuite-shell" class="hidden"></div>' +
    '<div class="main-content"></div>';

// A consumed guard pop must never reach the suite router; a fall-through pop
// with no suite hash lands here (the embedded-shell exit stub).
let shellCloseCalls = 0;
window.closeSuiteShell = () => { shellCloseCalls += 1; };
window.showToast = () => {};

const switcherBtn = () => document.getElementById('plexisuite-switcher-btn');
const switcher = () => document.getElementById('plexisuite-switcher');

const { state } = await import('../../src/js/suite/launcher/state.js');
state.apps = [
    { id: 'plexichat', label: 'PlexiChat', icon: 'chat', availability: 'available' },
    { id: 'plexistash', label: 'PlexiStash', icon: 'files', availability: 'available' },
];

const { renderSwitcher, handleHashChange } = await import('../../src/js/suite/launcher/router.js');
const { closeSwitcher, handleSwitcherKeydown } = await import('../../src/js/suite/launcher/shell.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');

// Mirror the shipped wiring (router init): the same handler serves both
// hashchange and popstate, and only the popstate leg consults the guard.
window.addEventListener('popstate', handleHashChange);
window.addEventListener('hashchange', handleHashChange);

function openSwitcher() {
    switcherBtn().focus();
    renderSwitcher();
}

test('Back closes the suite switcher instead of replaying the suite route', async () => {
    window.history.pushState({ suiteApp: null }, '', '#suite=home');
    openSwitcher();
    assert.equal(switcher().classList.contains('hidden'), false, 'switcher open after renderSwitcher');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the switcher pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, null, 'marker copies the current route state');
    assert.equal(switcherBtn().getAttribute('aria-expanded'), 'true', 'trigger reports expanded while open');
    assert.equal(window.__pcxHistoryDismiss?.has('suite-switcher'), true, 'guard registered for the switcher');

    window.history.back();
    await tick();

    assert.equal(switcher().classList.contains('hidden'), true, 'Back closed the switcher');
    assert.equal(switcherBtn().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Back close');
    assert.equal(document.activeElement === switcherBtn(), true, 'Back restored focus to the switcher button');
    assert.equal(shellCloseCalls, 0, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(window.__pcxHistoryDismiss?.has('suite-switcher'), false, 'guard spent after Back dismissal');
});

test('Escape close unregisters and its marker cleanup pop replays no route', async () => {
    openSwitcher();
    assert.equal(switcher().classList.contains('hidden'), false, 'switcher reopened');

    handleSwitcherKeydown(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(switcher().classList.contains('hidden'), true, 'Escape closes the switcher');
    assert.equal(switcherBtn().getAttribute('aria-expanded'), 'false', 'trigger reports collapsed after Escape');
    await tick();

    assert.equal(window.__pcxHistoryDismiss?.has('suite-switcher'), false, 'Escape unregistered the guard');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');
    assert.equal(shellCloseCalls, 0, 'the cleanup pop did not replay the suite route');

    // Guard spent: an ordinary Back falls through to the router again. The
    // landing entry carries no suite hash, so the fall-through takes the
    // embedded-shell exit stub instead of rendering a suite home.
    window.history.pushState({ step: 1 }, '', '/suite');
    window.history.pushState({ step: 2 }, '', '/suite?step=2');
    const closesBefore = shellCloseCalls;
    window.history.back();
    await tick();
    assert.equal(shellCloseCalls > closesBefore, true, 'ordinary Back (switcher closed) still reaches the suite router');
    assert.equal(switcher().classList.contains('hidden'), true, 'switcher stays closed');
});

test('the router consults the guard on popstate only, never on hashchange', () => {
    const routerSrc = readFileSync(
        new URL('../../src/js/suite/launcher/router.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        routerSrc.includes("event?.type === 'popstate' && handleHistoryPop(event)"),
        true,
        'handleHashChange consumes guarded popstate presses before routing',
    );
    assert.equal(
        routerSrc.includes('window.location.href === guardedPopHref'),
        true,
        'only the hashchange paired with a consumed popstate at the same href is suppressed',
    );
    assert.equal(
        routerSrc.includes("registerHistoryDismiss('suite-switcher', () => closeSwitcher())"),
        true,
        'renderSwitcher arms the Back guard with the Escape-equivalent close',
    );
    const shellSrc = readFileSync(
        new URL('../../src/js/suite/launcher/shell.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        shellSrc.includes("unregisterHistoryDismiss('suite-switcher')"),
        true,
        'closeSwitcher drops the guard on every UI/route close path',
    );
    // handleHistoryPop stays importable and side-effect free for a hashchange
    // shaped event object when no guard is armed.
    assert.equal(handleHistoryPop({ type: 'hashchange' }), false, 'unguarded pop falls through');
});
