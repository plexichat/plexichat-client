import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

const { createAnnouncer, rovingTabindex, trapFocus } = await import(
    '../../src/js/suite/apps/plexisum/local-viewer/a11y.js'
);

function keydown(key, extra = {}) {
    return new window.KeyboardEvent('keydown', {
        key, bubbles: true, cancelable: true, ...extra,
    });
}

test('announcer exposes polite and assertive live regions and dedupes repeats', () => {
    const announcer = createAnnouncer(window.document);
    window.document.body.appendChild(announcer);
    const [polite, assertive] = announcer.children;
    assert.equal(polite.getAttribute('role'), 'status');
    assert.equal(polite.getAttribute('aria-live'), 'polite');
    assert.equal(assertive.getAttribute('role'), 'alert');
    assert.equal(assertive.getAttribute('aria-live'), 'assertive');

    announcer.announce('Selected B2');
    assert.equal(polite.textContent, 'Selected B2');
    announcer.announce('Selected B2');
    assert.notEqual(polite.textContent, 'Selected B2', 'a change is forced for repeated messages');
    announcer.announce('Sync failed', 'error');
    assert.equal(assertive.textContent, 'Sync failed');
    assert.equal(polite.textContent.includes('Sync failed'), false);

    // A warning is advisory: it stays in the polite region instead of
    // pre-empting the user the way an assertive error does.
    announcer.announce('Draft recovered with limits', 'warning');
    assert.equal(polite.textContent, 'Draft recovered with limits');
    assert.equal(polite.getAttribute('aria-live'), 'polite');
    assert.equal(assertive.textContent.includes('Draft recovered'), false);
    announcer.clear();
    assert.equal(polite.textContent, '');
    assert.equal(assertive.textContent, '');
});

test('focus trap cycles Tab within a modal and restores the opener on detach', () => {
    const opener = window.document.createElement('button');
    window.document.body.appendChild(opener);
    opener.focus();
    const panel = window.document.createElement('div');
    const first = window.document.createElement('button');
    first.textContent = 'First';
    const last = window.document.createElement('button');
    last.textContent = 'Last';
    panel.append(first, last);
    window.document.body.appendChild(panel);

    // Capture the opener while it is focused, then move into the modal.
    const detach = trapFocus(panel, window.document);
    first.focus();
    last.dispatchEvent(keydown('Tab'));
    assert.ok(window.document.activeElement === first, 'Tab wraps to the first control');
    first.dispatchEvent(keydown('Tab', { shiftKey: true }));
    assert.ok(window.document.activeElement === last, 'Shift+Tab wraps to the last control');
    detach();
    assert.ok(window.document.activeElement === opener, 'focus returns to the opener');
});

test('sheet tabs use a single Tab stop and arrow keys move the active tab', () => {
    const container = window.document.createElement('div');
    const names = ['Sales', 'Costs', 'Summary'];
    for (const [index, name] of names.entries()) {
        const tab = window.document.createElement('button');
        tab.className = 'plexisum-sheet-tab';
        tab.textContent = name;
        tab.setAttribute('aria-selected', index === 0 ? 'true' : 'false');
        if (index === 0) tab.classList.add('is-active');
        let clicks = 0;
        tab.addEventListener('click', () => { clicks += 1; });
        tab.dataset.clicks = '0';
        Object.defineProperty(tab, 'clicks', { value: () => clicks });
        container.appendChild(tab);
    }
    window.document.body.appendChild(container);
    const detach = rovingTabindex(container, window.document);
    const tabs = Array.from(container.children);
    assert.deepEqual(tabs.map((t) => t.tabIndex), [0, -1, -1]);

    tabs[0].dispatchEvent(keydown('ArrowRight'));
    assert.deepEqual(tabs.map((t) => t.tabIndex), [-1, 0, -1]);
    assert.ok(window.document.activeElement === tabs[1]);
    assert.equal(tabs[1].clicks(), 1, 'moving activates the newly focused tab');
    tabs[1].dispatchEvent(keydown('End'));
    assert.ok(window.document.activeElement === tabs[2]);
    tabs[2].dispatchEvent(keydown('Home'));
    assert.ok(window.document.activeElement === tabs[0]);
    detach();
});
