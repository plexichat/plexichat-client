// Regression: the PlexiStash per-card action menu (createStashCardMenu in
// suite/launcher/home-view.js) was the follow-up candidate noted after the
// PlexiSum grid context menu fix: a role="menu" that never registered with
// the shared history-dismiss guard, so browser/Android Back navigated the
// suite route underneath it instead of closing it. The menu is
// multi-instance (one per card) and its pointer toggle, sibling-hide,
// document outside-click, menuitem-pick, and keyboard-helper open/close
// paths all bypassed one another, so dismissal is now funnelled through a
// single identity-checked entry under one shared key: any open arms the
// guard, opening another card swaps the armed entry under the same marker,
// every ordinary close releases it, and a menuitem pick holds it while its
// action runs. Exercised against happy-dom's real history stack;
// scalar/attribute assertions only.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const MARKER = '__pcxHistoryDismiss';
const KEY = 'plexistash-card-menu';
const tick = () => new Promise((resolve) => { setTimeout(resolve, 60); });

const window = new Window({ url: 'https://plexichat.example/suite' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
globalThis.Event = window.Event;
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.cancelAnimationFrame = () => {};
globalThis.fetch = async () => { throw new Error('offline in test'); };
window.showToast = () => {};
window.confirm = () => false;

const { createStashCardMenu } = await import('../../src/js/suite/launcher/home-view.js');
const { ctx } = await import('../../src/js/suite/launcher/context.js');
const { handleHistoryPop } = await import('../../src/js/ui/history-dismiss.js');
const guard = window.__pcxHistoryDismiss;

// Mirror the shipped wiring: the standalone launcher router consults the
// shared guard on popstate before replaying a route.
let consumedPops = 0;
window.addEventListener('popstate', (event) => {
    if (event?.type === 'popstate' && handleHistoryPop(event)) consumedPops += 1;
});

function setupCards() {
    document.body.innerHTML = '';
    const first = createStashCardMenu({ id: 'a', title: 'Alpha' }, 'plexistash');
    const second = createStashCardMenu({ id: 'b', title: 'Beta' }, 'plexistash');
    document.body.append(first, second);
    return {
        triggerA: first.querySelector('.plexistash-card-more'),
        triggerB: second.querySelector('.plexistash-card-more'),
        menuA: first.querySelector('.plexistash-card-menu'),
        menuB: second.querySelector('.plexistash-card-menu'),
    };
}

function menuItem(menu, label) {
    return Array.from(menu.querySelectorAll('.plexistash-card-menu-item'))
        .find((button) => button.textContent.includes(label));
}

function pressOnFocused(key) {
    document.activeElement.dispatchEvent(
        new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
}

afterEach(async () => {
    // Drain any armed guard through the documented outside-click funnel so
    // no test leaks a marker (or registry entry) into the next one.
    document.dispatchEvent(new window.Event('click', { bubbles: true }));
    ctx.openSuiteHome = undefined;
    ctx.loadDomainHome = undefined;
    await tick();
    document.body.innerHTML = '';
});

test('Back closes a pointer-opened card menu instead of replaying the suite route', async () => {
    const { triggerA, menuA } = setupCards();
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.focus();
    triggerA.click();
    assert.equal(menuA.hidden, false, 'menu open after trigger click');
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the menu pushes one marker history entry');
    assert.equal(window.history.state?.suiteApp, 'plexistash', 'marker copies the current route state');
    assert.equal(guard.has(KEY), true, 'guard registered for the card menu');

    window.history.back();
    await tick();

    assert.equal(menuA.hidden, true, 'Back closed the card menu');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'Back retracted aria-expanded');
    assert.equal(document.activeElement === triggerA, true, 'Back returned focus to the trigger like Escape');
    assert.equal(consumedPops > 0, true, 'the Back pop was consumed by the guard, not replayed as a route');
    assert.equal(guard.has(KEY), false, 'guard spent after Back dismissal');
});

test('opening a second card swaps the guard under the same marker and Back closes only it', async () => {
    const { triggerA, triggerB, menuA, menuB } = setupCards();
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.focus();
    triggerA.click();
    const firstToken = window.history.state?.[MARKER];
    assert.notEqual(firstToken, undefined, 'first open pushed a marker entry');

    triggerB.click();
    assert.equal(menuA.hidden, true, 'opening the second card hid the first menu');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'first trigger retracted');
    assert.equal(menuB.hidden, false, 'second menu is open');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'true', 'second trigger expanded');
    assert.equal(window.history.state?.[MARKER], firstToken,
        'switching cards held the guard across the swap instead of pushing a second marker');
    assert.equal(guard.has(KEY), true, 'guard still armed after the swap');

    window.history.back();
    await tick();

    assert.equal(menuB.hidden, true, 'Back closed the second card menu');
    assert.equal(triggerB.getAttribute('aria-expanded'), 'false', 'second trigger retracted after Back');
    assert.equal(document.activeElement === triggerB, true, 'Back returned focus to the second trigger');
    assert.equal(menuA.hidden, true, 'first menu stays closed');
    assert.equal(guard.has(KEY), false, 'guard spent after Back dismissal');
});

test('outside click and trigger toggle both release the guard and pop the marker', async () => {
    const { triggerA, menuA } = setupCards();
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.click();
    assert.equal(guard.has(KEY), true, 'guard armed after open');
    document.dispatchEvent(new window.Event('click', { bubbles: true }));
    assert.equal(menuA.hidden, true, 'outside click closed the menu');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'outside click retracted aria-expanded');
    assert.equal(guard.has(KEY), false, 'outside click unregistered the guard');
    await tick();
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped from history');

    // Reopen and toggle closed through the same trigger.
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');
    triggerA.click();
    assert.equal(menuA.hidden, false, 'menu reopened');
    assert.equal(guard.has(KEY), true, 'guard re-armed after reopen');
    triggerA.click();
    assert.equal(menuA.hidden, true, 'toggle click closed the menu');
    assert.equal(guard.has(KEY), false, 'toggle click unregistered the guard');
    await tick();
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped after toggle close');
});

test('keyboard open arms the guard and Escape releases it', async () => {
    const { triggerA, menuA } = setupCards();
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.focus();
    pressOnFocused('Enter');
    assert.equal(menuA.hidden, false, 'menu opened by keyboard');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'true', 'trigger announces open');
    assert.equal(guard.has(KEY), true, 'keyboard open armed the guard');
    assert.notEqual(window.history.state?.[MARKER], undefined, 'keyboard open pushed a marker');
    assert.equal(document.activeElement === menuItem(menuA, 'Preview'), true, 'focus inside the menu');

    pressOnFocused('Escape');
    assert.equal(menuA.hidden, true, 'Escape closed the menu');
    assert.equal(triggerA.getAttribute('aria-expanded'), 'false', 'Escape retracted aria-expanded');
    assert.equal(document.activeElement === triggerA, true, 'Escape returned focus to the trigger');
    assert.equal(guard.has(KEY), false, 'Escape unregistered the guard');
    await tick();
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped after Escape');
});

test('a keyboard-activated pick that navigates keeps its route and spends the guard', async () => {
    const { triggerA, menuA } = setupCards();
    let navigated = false;
    ctx.openSuiteHome = () => {
        navigated = true;
        window.history.pushState({ suiteApp: 'plexistash', item: 'a' }, '', '#suite=plexistash/a');
    };
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.focus();
    pressOnFocused('Enter');
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');
    pressOnFocused('ArrowDown');
    assert.equal(document.activeElement === menuItem(menuA, 'Details'), true, 'Details is the active item');

    // Enter activates Details: the item click runs synchronously (including
    // the navigation push) and the keyboard helper's post-activation close
    // fires inside the same dispatch -- but the pick holds the guard until
    // its finally runs, so synchronously after the dispatch the guard must
    // still be armed.
    pressOnFocused('Enter');
    assert.equal(navigated, true, 'pick ran the menuitem action');
    assert.equal(menuA.hidden, true, 'pick closed the menu');
    assert.equal(guard.has(KEY), true, 'helper post-activation close did not release the held guard early');

    await tick();
    assert.equal(guard.has(KEY), false, 'pick released the guard after running the action');
    assert.equal(window.history.state?.suiteApp, 'plexistash', 'the cleanup did not travel back over the navigation');
    assert.equal(window.history.state?.item, 'a', 'still on the picked item route');
});

test('a pointer pick whose action declines (confirm=false) still releases the guard', async () => {
    const { triggerA, menuA } = setupCards();
    window.history.pushState({ suiteApp: 'plexistash' }, '', '#suite=plexistash');

    triggerA.click();
    assert.equal(guard.has(KEY), true, 'guard armed before the pick');

    menuItem(menuA, 'Delete').click();
    assert.equal(menuA.hidden, true, 'pick closed the menu');
    await tick();

    assert.equal(guard.has(KEY), false, 'finally released the guard after the declined action');
    assert.equal(window.history.state?.[MARKER], undefined, 'marker entry popped after the pick');
    assert.equal(window.history.state?.suiteApp, 'plexistash', 'route state survives the marker cleanup');
});
