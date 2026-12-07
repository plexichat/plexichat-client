// The settings page mobile menu button is a disclosure control: it shows and
// hides the settings sidebar panel. The trigger must expose aria-expanded and
// keep it in sync with the panel's visibility on every toggle path (button
// click and overlay click), otherwise screen-reader users cannot tell whether
// the sidebar is open or closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

function buildSettingsShell() {
    document.body.innerHTML = `
        <button id="settings-mobile-menu-btn" class="icon-btn"></button>
        <aside class="settings-sidebar"></aside>
        <div class="mobile-overlay"></div>
    `;
    return {
        trigger: document.getElementById('settings-mobile-menu-btn'),
        sidebar: document.querySelector('.settings-sidebar'),
        overlay: document.querySelector('.mobile-overlay'),
    };
}

// Importing the module wires a DOMContentLoaded listener that binds the
// disclosure handlers. happy-dom does not fire that event on its own, so we
// dispatch it explicitly once the fixture is in place.
await import('../../src/js/settings-page.js');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

test('settings mobile menu toggle exposes aria-expanded that tracks the sidebar', () => {
    const { trigger, sidebar, overlay } = buildSettingsShell();
    // Re-run the binding for this fixture (the module's listener already ran
    // against an empty body at import time, so re-dispatch for fresh nodes).
    document.dispatchEvent(new window.Event('DOMContentLoaded'));

    // Closed at rest: the trigger must carry the state attribute up front.
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(sidebar.classList.contains('open'), false);

    // Opening via the trigger reveals the panel and flips aria-expanded true.
    trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), true, 'sidebar open after trigger click');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'aria-expanded true while open');

    // Closing via the same trigger hides the panel and flips it back to false.
    trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), false, 'sidebar closed after second click');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'aria-expanded false after close');

    // The overlay is a second close path; it must also refresh the trigger.
    trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'aria-expanded true after reopen');
    overlay.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), false, 'sidebar closed via overlay');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'aria-expanded false after overlay close');
});
