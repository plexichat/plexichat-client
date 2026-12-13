// Regression: the shared workspace-header "Export" dropdown
// (renderExportDropdown in suite/shared/workspace-header.js) was the
// remaining suite popover noted as a follow-up after the command-palette
// Back-dismiss fix: a role="menu" opened over the suite hash route that
// never registered with the shared history-dismiss guard, so
// browser/Android Back navigated the route underneath it instead of
// closing it -- the same defect class fixed for the launcher
// suite-switcher, the app picker / settings menu, the shortcuts overlay
// and the command palette. Opening now arms the guard with the
// Escape-equivalent close (closeMenu(true), focus back to the trigger);
// every close path funnels through closeMenu(), which unregisters. Item
// picks hide first but hold the guard while onExport runs, then release
// it in a finally: a synchronous navigation pushes above the marker
// (app-picker pattern) and a throwing export cannot strand the guard.
// Exercised against happy-dom's real history stack; scalar/attribute
// assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const KEY = 'suite-export-dropdown';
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

const { renderExportDropdown } = await import('../../src/js/suite/shared/workspace-header.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const guard = window.__pcxHistoryDismiss;

let exported = null;
let exportBehavior = () => {};
const wrapper = renderExportDropdown(
    [{ id: 'html', label: 'HTML' }, { id: 'pdf', label: 'PDF' }],
    (format) => { exported = format.id; exportBehavior(format); },
);
document.body.appendChild(wrapper);
const toggle = wrapper.querySelector('button');
const menu = wrapper.querySelector('.plexisuite-export-menu');
const items = wrapper.querySelectorAll('.plexisuite-export-item');

// Mirror the shipped wiring: both the standalone launcher router and the
// app shell popstate leg consult the shared guard before replaying a route.
let consumedPops = 0;
window.addEventListener('popstate', (event) => {
    if (event?.type === 'popstate' && handleHistoryPop(event)) consumedPops += 1;
});

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

function openMenu() {
    click(toggle);
}

test('Back closes the export dropdown instead of replaying the suite route', async () => {
    assert.ok(guard && typeof guard.has === 'function', 'history-dismiss bridge published for the test window');
    window.history.pushState({ suiteApp: null }, '', '#suite=home');
    openMenu();
    assert.equal(menu.classList.contains('hidden'), false, 'menu open after trigger click');
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the dropdown pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, null, 'marker copies the current route state');
    assert.equal(guard.has(KEY), true, 'guard registered for the export dropdown');

    window.history.back();
    await tick();

    assert.equal(menu.classList.contains('hidden'), true, 'Back closed the dropdown');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded reset after Back');
    assert.equal(document.activeElement === toggle, true, 'Back returned focus to the trigger like Escape');
    assert.equal(consumedPops > 0, true, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(guard.has(KEY), false, 'guard spent after Back dismissal');
});

test('Escape close unregisters and its marker cleanup pop replays no route', async () => {
    openMenu();
    assert.equal(menu.classList.contains('hidden'), false, 'menu reopened');

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(menu.classList.contains('hidden'), true, 'Escape closes the dropdown');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'aria-expanded reset after Escape');
    await tick();

    assert.equal(guard.has(KEY), false, 'Escape unregistered the guard');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');

    // Guard spent: an ordinary Back falls through unconsumed.
    window.history.pushState({ step: 1 }, '', '/suite');
    window.history.pushState({ step: 2 }, '', '/suite?step=2');
    const consumedBefore = consumedPops;
    window.history.back();
    await tick();
    assert.equal(consumedPops, consumedBefore, 'ordinary Back (dropdown closed) is not consumed by the guard');
    assert.equal(menu.classList.contains('hidden'), true, 'dropdown stays closed');
});

test('a pick that navigates synchronously keeps its route and spends the guard', async () => {
    exported = null;
    exportBehavior = () => {
        window.history.pushState({ suiteApp: 'plexisum' }, '', '#suite=plexisum');
    };
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    openMenu();
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    click(items[0]);
    assert.equal(exported, 'html', 'pick ran the export callback');
    assert.equal(menu.classList.contains('hidden'), true, 'pick closed the dropdown');
    assert.equal(guard.has(KEY), false, 'pick released the guard after running the export');
    await tick();
    assert.equal(window.history.state?.suiteApp, 'plexisum',
        'the cleanup pop did not travel back over the synchronous navigation');
    exportBehavior = () => {};
});

test('a pick whose export throws still releases the guard', async () => {
    exported = null;
    exportBehavior = () => { throw new Error('export boom'); };
    window.history.pushState({ suiteApp: 'home' }, '', '#suite=home');
    openMenu();
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    try {
        click(items[1]);
    } catch {
        // Listener errors may propagate out of dispatch in some DOMs.
    }
    assert.equal(exported, 'pdf', 'pick reached the export callback');
    assert.equal(menu.classList.contains('hidden'), true, 'throwing pick still closed the dropdown');
    assert.equal(guard.has(KEY), false, 'finally released the guard despite the throw');
    await tick();
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped after the throwing pick');
    exportBehavior = () => {};
});

test('export dropdown arms the guard on open, drops it on close, and the router consults popstate only', () => {
    const src = readFileSync(
        new URL('../../src/js/suite/shared/workspace-header.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        src.includes("registerHistoryDismiss(HISTORY_DISMISS_KEY, () => closeMenu(true))"),
        true,
        'revealing the dropdown registers the Escape-equivalent closeMenu(true)',
    );
    assert.equal(
        src.includes('unregisterHistoryDismiss(HISTORY_DISMISS_KEY)'),
        true,
        'the closeMenu funnel and the pick release unregister the guard',
    );
    const routerSrc = readFileSync(
        new URL('../../src/js/suite/launcher/router.js', import.meta.url),
        'utf8',
    );
    assert.equal(
        routerSrc.includes("event?.type === 'popstate' && handleHistoryPop(event)"),
        true,
        'standalone router consults the guard on popstate only, so Back reaches this dropdown',
    );
    // An unguarded pop falls through: handleHistoryPop stays side-effect free
    // for a hashchange-shaped event when no guard is armed.
    assert.equal(handleHistoryPop({ type: 'hashchange' }), false, 'unguarded pop falls through');
});
