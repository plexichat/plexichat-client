// Regression: the mobile channel and members sidebars are near-full-screen
// overlays opened by a click on the hamburger / members button. That trigger
// sits outside the overlay in DOM order, so focus stayed on it and keyboard
// users could not reach the panel's controls or dismiss it without a long Tab
// tour of the page. The open paths now focus the panel's first control.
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

afterEach(() => { document.body.innerHTML = ''; });

test('click-opened mobile channel sidebar moves focus off the hamburger into the panel', () => {
    fixture();
    const trigger = document.getElementById('mobile-menu-btn');
    trigger.focus();
    assert.equal(document.activeElement === trigger, true, 'trigger focused before open');

    MobileManager.toggleChannelSidebar();

    const sidebar = document.querySelector('.channel-sidebar');
    assert.equal(sidebar.classList.contains('open'), true, 'channel sidebar opened');
    assert.equal(document.activeElement === trigger, false, 'focus left the hamburger trigger');
    assert.equal(sidebar.contains(document.activeElement), true, 'focus is inside the opened panel');
    assert.equal(document.activeElement === sidebar.querySelector('.channel-link'), true,
        'focus landed on the first panel control');
});

test('click-opened mobile members sidebar moves focus into the panel', () => {
    fixture();
    const trigger = document.getElementById('mobile-members-btn');
    trigger.focus();

    MobileManager.toggleMembersSidebar();

    const sidebar = document.querySelector('.members-sidebar');
    assert.equal(sidebar.classList.contains('open'), true, 'members sidebar opened');
    assert.equal(document.activeElement === trigger, false, 'focus left the members trigger');
    assert.equal(sidebar.contains(document.activeElement), true, 'focus is inside the opened members panel');
    assert.equal(document.activeElement === sidebar.querySelector('.member-link'), true,
        'focus landed on the first members control');
});

test('openMembersSidebar also focuses the panel', () => {
    fixture();
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();

    MobileManager.openMembersSidebar();

    const sidebar = document.querySelector('.members-sidebar');
    assert.equal(document.activeElement === trigger, false, 'focus left the trigger');
    assert.equal(sidebar.contains(document.activeElement), true, 'focus moved into the members panel');
});
