// Regression: the mobile channel/members sidebars are only translated
// off-screen when closed -- they stay laid out and focusable. Opening moved
// focus into the panel (focusSidebarOnOpen), but dismissing it (Escape,
// overlay tap, re-tapping the trigger) left focus on a control inside the
// now-invisible panel, so the next Tab presses walked through off-screen
// content. Dismissal restores focus to the element that opened the panel.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example/app' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.AppState = undefined;
globalThis.requestAnimationFrame = (cb) => cb();

await import('../../src/js/mobile.js');
const MobileManager = win.MobileManager;

function fixture() {
    document.body.innerHTML = `
        <button id="mobile-menu-btn"></button>
        <button id="mobile-members-btn" aria-expanded="false"></button>
        <div class="mobile-overlay"></div>
        <aside class="server-sidebar"></aside>
        <aside class="channel-sidebar">
            <a href="#channels" class="channel-link">Channels</a>
        </aside>
        <aside class="members-sidebar">
            <a href="#members" class="member-link">Members</a>
        </aside>
    `;
}

afterEach(() => {
    document.body.innerHTML = '';
    MobileManager.isMobile = false;
    MobileManager._sidebarOpener = null;
});

test('re-tapping the hamburger restores focus to it after closing', () => {
    fixture();
    const trigger = document.getElementById('mobile-menu-btn');
    trigger.focus();

    MobileManager.toggleChannelSidebar();
    assert.equal(document.activeElement === document.querySelector('.channel-link'), true,
        'focus moved into the opened panel');

    MobileManager.toggleChannelSidebar();
    assert.equal(document.querySelector('.channel-sidebar').classList.contains('open'), false,
        'panel closed');
    assert.equal(document.activeElement === trigger, true,
        'focus returned to the hamburger instead of staying in the hidden panel');
});

test('overlay tap restores focus to the hamburger', () => {
    fixture();
    MobileManager.setupMobileOverlay();
    const trigger = document.getElementById('mobile-menu-btn');
    trigger.focus();
    MobileManager.openChannelSidebar();

    document.querySelector('.mobile-overlay')
        .dispatchEvent(new win.MouseEvent('click', { bubbles: true }));

    assert.equal(MobileManager.isChannelSidebarOpen(), false, 'overlay tap closed the panel');
    assert.equal(document.activeElement === trigger, true, 'focus returned to the opener');
});

test('Escape restores focus to the hamburger', () => {
    fixture();
    MobileManager.isMobile = true;
    MobileManager._escapeDismissBound = false;
    MobileManager._setupEscapeDismiss();
    const trigger = document.getElementById('mobile-menu-btn');
    trigger.focus();
    MobileManager.openChannelSidebar();

    document.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape' }));

    assert.equal(MobileManager.isChannelSidebarOpen(), false, 'Escape closed the panel');
    assert.equal(document.activeElement === trigger, true, 'focus returned to the opener');
});

test('closing the members panel returns focus to the members button', () => {
    fixture();
    const trigger = document.getElementById('mobile-members-btn');
    trigger.focus();

    MobileManager.toggleMembersSidebar();
    assert.equal(document.activeElement === document.querySelector('.member-link'), true,
        'focus moved into the members panel');

    MobileManager.toggleMembersSidebar();
    assert.equal(MobileManager.isMembersSidebarOpen(), false, 'members panel closed');
    assert.equal(document.activeElement === trigger, true, 'focus returned to the members trigger');
});

test('swipe-opened panel falls back to the hamburger when nothing was focused', () => {
    fixture();
    MobileManager.openChannelSidebar();
    MobileManager.closeAllSidebars({ restoreFocus: true });

    assert.equal(document.activeElement === document.getElementById('mobile-menu-btn'), true,
        'fallback goes to the hamburger, not the body');
});

test('selection-driven close does not steal focus from the next view', () => {
    fixture();
    const trigger = document.getElementById('mobile-menu-btn');
    trigger.focus();
    MobileManager.openChannelSidebar();
    const link = document.querySelector('.channel-link');
    assert.equal(document.activeElement === link, true, 'panel control holds focus');

    MobileManager.closeAllSidebars();

    assert.equal(document.activeElement === link, true,
        'non-dismissal close leaves focus for the app to hand off');
    assert.equal(document.activeElement === trigger, false, 'focus was not yanked back to the trigger');
});
