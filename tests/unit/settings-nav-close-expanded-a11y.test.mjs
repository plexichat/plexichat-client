// Selecting a settings section on mobile is a second close path for the
// settings sidebar disclosure (navigation.js closes the panel directly rather
// than going through the menu button handler). The trigger's aria-expanded
// must be resynced on that path too, or assistive tech keeps announcing the
// sidebar as expanded while its panel is hidden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/settings-page.js');
const { setupNavigation } = await import('../../src/js/settings/navigation.js');
document.dispatchEvent(new window.Event('DOMContentLoaded'));

test('nav section click closes the mobile settings sidebar and resyncs aria-expanded', () => {
    document.body.className = 'mobile-layout';
    document.body.innerHTML = `
        <button id="settings-mobile-menu-btn" class="icon-btn"></button>
        <aside class="settings-sidebar"></aside>
        <div class="mobile-overlay"></div>
        <nav class="settings-nav"><a href="#profile" data-section="profile">Profile</a></nav>
        <section id="profile-section" class="settings-section"></section>
    `;
    // Re-bind the disclosure handlers against these fresh nodes.
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    setupNavigation();

    const trigger = document.getElementById('settings-mobile-menu-btn');
    const sidebar = document.querySelector('.settings-sidebar');
    const overlay = document.querySelector('.mobile-overlay');
    const link = document.querySelector('.settings-nav a[data-section]');

    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'closed at rest');

    trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), true, 'sidebar open via trigger');
    assert.equal(overlay.classList.contains('active'), true, 'overlay active via trigger');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'expanded while open');

    // This is the gap: navigation.js closes the sidebar without going through
    // the menu button's own toggle handler.
    link.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(sidebar.classList.contains('open'), false, 'sidebar closed via nav click');
    assert.equal(overlay.classList.contains('active'), false, 'overlay inactive via nav click');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false',
        'aria-expanded resynced after nav close');
});
