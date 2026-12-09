// Regression: the mobile settings drawer had no dismissal path of its own
// once focus was moved inside it. settings-page.js focuses the first nav
// control on open and the drawer contains no close button, but no Escape
// handler existed anywhere in the settings drawer code, so a keyboard user
// could only tab back out to the trigger hidden behind the overlay. The
// overlay/trigger close paths also left focus on the now-off-screen link
// they had just hidden. The main mobile drawers in mobile.js already close
// on Escape (yielding to an open modal) and restore focus to their trigger;
// the settings drawer now does the same on every close path.
// Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

await import('../../src/js/settings-page.js');

function buildFixture() {
    document.body.innerHTML = `
        <button id="settings-mobile-menu-btn" class="icon-btn" type="button"></button>
        <aside class="settings-sidebar" tabindex="0">
            <nav class="settings-nav">
                <a href="#profile" data-section="profile">Profile</a>
            </nav>
        </aside>
        <div class="mobile-overlay"></div>
    `;
    // Re-bind the disclosure handlers against these fresh nodes.
    document.dispatchEvent(new window.Event('DOMContentLoaded'));
    return {
        trigger: document.getElementById('settings-mobile-menu-btn'),
        sidebar: document.querySelector('.settings-sidebar'),
        overlay: document.querySelector('.mobile-overlay'),
        link: document.querySelector('.settings-nav a[data-section]'),
    };
}

function openDrawerViaTrigger(fx) {
    fx.trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(fx.sidebar.classList.contains('open'), true, 'drawer open after trigger click');
    assert.equal(document.activeElement === fx.link, true, 'focus moved into the drawer on open');
}

function pressEscape() {
    const target = document.activeElement || document;
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
    }));
}

test('Escape closes the settings drawer and returns focus to the trigger', () => {
    const fx = buildFixture();
    openDrawerViaTrigger(fx);

    pressEscape();

    assert.equal(fx.sidebar.classList.contains('open'), false, 'Escape closes the drawer');
    assert.equal(fx.overlay.classList.contains('active'), false, 'Escape deactivates the overlay');
    assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false', 'Escape resyncs aria-expanded');
    assert.equal(document.activeElement === fx.trigger, true,
        'focus is handed back to the trigger, not stranded in the hidden drawer');
});

test('overlay tap closes the settings drawer and returns focus to the trigger', () => {
    const fx = buildFixture();
    openDrawerViaTrigger(fx);

    fx.overlay.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(fx.sidebar.classList.contains('open'), false, 'overlay click closes the drawer');
    assert.equal(document.activeElement === fx.trigger, true,
        'focus is handed back to the trigger after an overlay dismissal');
});

test('re-tapping the trigger closes the settings drawer and keeps focus on it', () => {
    const fx = buildFixture();
    openDrawerViaTrigger(fx);

    fx.trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

    assert.equal(fx.sidebar.classList.contains('open'), false, 'second trigger click closes the drawer');
    assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false', 'aria-expanded resynced on toggle close');
    assert.equal(document.activeElement === fx.trigger, true, 'focus stays on the trigger');
});

test('Escape is left to an open modal dialog instead of closing the drawer', () => {
    const fx = buildFixture();
    const modal = document.createElement('div');
    modal.className = 'modal';
    document.body.appendChild(modal);
    openDrawerViaTrigger(fx);

    pressEscape();
    assert.equal(fx.sidebar.classList.contains('open'), true,
        'an open modal owns Escape, so the drawer underneath stays open');

    modal.remove();
    pressEscape();
    assert.equal(fx.sidebar.classList.contains('open'), false,
        'Escape closes the drawer once no modal is open');
});

test('Escape with the drawer closed is a no-op that does not steal focus', () => {
    const fx = buildFixture();
    fx.trigger.focus();
    assert.equal(fx.sidebar.classList.contains('open'), false, 'drawer starts closed');

    pressEscape();

    assert.equal(fx.sidebar.classList.contains('open'), false, 'drawer stays closed');
    assert.equal(document.activeElement === fx.trigger, true, 'focus is untouched');
});

test('both shipped copies dismiss on Escape and restore focus to the trigger', () => {
    for (const rel of ['../../src/js/settings-page.js', '../../public/js/settings-page.js']) {
        const src = readFileSync(new URL(rel, import.meta.url), 'utf8');
        const closeStart = src.indexOf('function closeSidebar()');
        assert.notEqual(closeStart, -1, `${rel}: a single close path exists`);
        const closeEnd = src.indexOf('function toggleSidebar()', closeStart);
        const closeBody = src.slice(closeStart, closeEnd);
        assert.match(closeBody, /sidebar\.classList\.remove\("open"\)/,
            `${rel}: the close path hides the drawer`);
        assert.match(closeBody, /mobileMenuBtn\.focus\(\)/,
            `${rel}: the close path hands focus back to the trigger`);

        const escapeStart = src.indexOf('addEventListener("keydown"');
        assert.notEqual(escapeStart, -1, `${rel}: an Escape keydown handler is bound`);
        const escapeBody = src.slice(escapeStart, escapeStart + 400);
        assert.match(escapeBody, /event\.key !== "Escape"/,
            `${rel}: the handler filters on Escape`);
        assert.match(escapeBody, /\.modal:not\(\.hidden\)/,
            `${rel}: the handler yields to an open modal`);
        assert.match(escapeBody, /closeSidebar\(\)/,
            `${rel}: Escape dismisses through the shared close path`);

        const toggleStart = src.indexOf('function toggleSidebar()');
        const toggle = src.slice(toggleStart, src.indexOf('if (mobileMenuBtn)', toggleStart));
        assert.match(toggle, /closeSidebar\(\)/,
            `${rel}: the trigger toggle closes through the shared close path`);
        assert.ok(src.indexOf('overlay.addEventListener("click", closeSidebar)') !== -1,
            `${rel}: the overlay dismisses through the shared close path`);
    }
});
