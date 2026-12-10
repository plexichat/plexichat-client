// Regression for the two divergences flagged on the settings drawer:
//
// 1. The SERVED copy (public/js/settings-page.js, loaded by settings.html)
//    never synced aria-expanded on #settings-mobile-menu-btn, while the
//    src/ copy did -- the shipped trigger announced no state at all.
// 2. Browser Back with the drawer open replayed the settings-section
//    history entry underneath (navigation.js popstate) instead of closing
//    the drawer, unlike the main mobile drawers guarded by
//    ui/history-dismiss.js. The classic drawer script now registers with
//    that shared guard through the window bridge the module publishes, and
//    navigation.js consults the guard before replaying a section.
//
// Exercised against happy-dom's real history stack (pushState/back fire
// popstate); scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';
const tick = () => new Promise((resolve) => setTimeout(resolve, 30));

// --- 1. Served public copy: aria-expanded must track the drawer. ---
test('shipped public settings-page.js syncs aria-expanded on every close path', () => {
    const pubSrc = readFileSync(new URL('../../public/js/settings-page.js', import.meta.url), 'utf8');
    const win = new Window({ url: 'https://host/settings.html' });
    win.document.body.innerHTML = `
        <button id="settings-mobile-menu-btn"></button>
        <aside class="settings-sidebar" tabindex="0">
            <nav class="settings-nav"><a href="#profile" data-section="profile">Profile</a></nav>
        </aside>
        <div class="mobile-overlay"></div>`;
    win.eval(pubSrc);
    win.document.dispatchEvent(new win.Event('DOMContentLoaded', { bubbles: true }));

    const trigger = win.document.getElementById('settings-mobile-menu-btn');
    const sidebar = win.document.querySelector('.settings-sidebar');
    const overlay = win.document.querySelector('.mobile-overlay');
    const link = win.document.querySelector('.settings-nav a[data-section]');

    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'closed at rest carries aria-expanded=false');

    trigger.click();
    assert.equal(sidebar.classList.contains('open'), true, 'trigger opens the drawer');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'open flips aria-expanded=true');

    trigger.click();
    assert.equal(sidebar.classList.contains('open'), false, 're-tap closes the drawer');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 're-tap resyncs aria-expanded=false');

    trigger.click();
    overlay.click();
    assert.equal(sidebar.classList.contains('open'), false, 'overlay closes the drawer');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'overlay close resyncs aria-expanded=false');

    trigger.click();
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'reopened before Escape');
    link.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), false, 'Escape closes the drawer');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'Escape resyncs aria-expanded=false');
    assert.equal(win.document.activeElement === trigger, true, 'Escape returns focus to the trigger');
});

// --- 2. Back closes the drawer first; ordinary Back still navigates. ---
const window = new Window({ url: 'https://host/settings.html' });
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/ui/history-dismiss.js'); // publishes window.__pcxHistoryDismiss
await import('../../src/js/settings-page.js');
const { setupNavigation } = await import('../../src/js/settings/navigation.js');

function buildFixture() {
    document.body.innerHTML = `
        <button id="settings-mobile-menu-btn"></button>
        <aside class="settings-sidebar" tabindex="0">
            <nav class="settings-nav">
                <a href="#profile" data-section="profile">Profile</a>
                <a href="#security" data-section="security">Security</a>
            </nav>
        </aside>
        <div class="mobile-overlay"></div>
        <section id="profile-section" class="settings-section"></section>
        <section id="security-section" class="settings-section"></section>`;
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    setupNavigation();
    return {
        trigger: document.getElementById('settings-mobile-menu-btn'),
        sidebar: document.querySelector('.settings-sidebar'),
        overlay: document.querySelector('.mobile-overlay'),
        profile: document.getElementById('profile-section'),
        security: document.getElementById('security-section'),
    };
}

function openViaTrigger(fx) {
    fx.trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(fx.sidebar.classList.contains('open'), true, 'drawer open via trigger');
}

test('Back closes the settings drawer instead of replaying the section underneath', async () => {
    const fx = buildFixture();
    assert.equal(fx.profile.classList.contains('active'), true, 'profile active at rest');

    // A stale section entry Back would wrongly land on if it replayed:
    // pushing it does not activate it (no popstate), the panel stays profile.
    window.history.pushState({ settingsSection: 'security' }, '', '/settings.html');
    assert.equal(fx.profile.classList.contains('active'), true, 'pushState alone does not switch sections');

    openViaTrigger(fx);
    assert.notEqual(window.history.state?.[MARKER], undefined,
        'opening the drawer pushes one marker history entry');
    assert.equal(window.history.state?.settingsSection, 'security',
        'the marker copies the entry underneath, section state included');

    window.history.back();
    await tick();

    assert.equal(window.history.state?.settingsSection, 'security',
        'Back landed on the security-state entry underneath the marker');
    assert.equal(fx.sidebar.classList.contains('open'), false, 'Back closed the drawer');
    assert.equal(fx.overlay.classList.contains('active'), false, 'Back deactivated the overlay');
    assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false', 'Back resynced aria-expanded=false');
    assert.equal(document.activeElement === fx.trigger, true, 'Back returned focus to the trigger');
    assert.equal(fx.profile.classList.contains('active'), true,
        'Back did not replay the security section underneath the drawer');
    assert.equal(fx.security.classList.contains('active'), false, 'security panel stays inactive');

    // UI close (Escape) must pop the marker, and that cleanup pop must not
    // replay the section either.
    openViaTrigger(fx);
    const link = fx.sidebar.querySelector('a[data-section]');
    (document.activeElement || link).dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
    assert.equal(fx.sidebar.classList.contains('open'), false, 'Escape closes the reopened drawer');
    assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false', 'Escape resyncs aria-expanded=false');
    await tick();
    assert.equal(fx.profile.classList.contains('active'), true,
        'the marker cleanup pop after Escape does not replay the section');

    // With the drawer closed the guard is spent: Back navigates sections again.
    window.history.pushState({ settingsSection: 'security' }, '', '/settings.html');
    window.history.back();
    await tick();
    assert.equal(fx.security.classList.contains('active'), true,
        'ordinary Back (drawer closed) still replays the section entry');
    assert.equal(fx.sidebar.classList.contains('open'), false, 'drawer stays closed');
});

// --- 3. Both classic copies carry the same Back + aria wiring. ---
test('both shipped copies and the module guard carry the Back wiring', () => {
    for (const rel of ['../../src/js/settings-page.js', '../../public/js/settings-page.js']) {
        const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
        assert.match(src, /function syncExpanded\(\)/, `${rel}: aria-expanded sync exists`);
        assert.match(src, /register\("settings-sidebar", closeSidebar\)/,
            `${rel}: opening registers the drawer with the Back guard`);
        assert.match(src, /unregister\("settings-sidebar"\)/,
            `${rel}: closing unregisters the drawer from the Back guard`);
        assert.match(src, /__pcxHistoryDismiss/,
            `${rel}: the classic script reaches the guard through the window bridge`);
    }
    const guard = readFileSync(new URL('../../src/js/ui/history-dismiss.js', import.meta.url), 'utf8');
    assert.match(guard, /window\.__pcxHistoryDismiss = \{/,
        'history-dismiss publishes the shared instance for classic scripts');
    const nav = readFileSync(new URL('../../src/js/settings/navigation.js', import.meta.url), 'utf8');
    assert.match(nav, /if \(handleHistoryPop\(event\)\) return;/,
        'navigation.js consults the Back guard before replaying a section');
});
