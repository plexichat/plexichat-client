// Keyboard focus regression: activating a row in the user panel's tools menu
// (Notifications, Audit Logs, Bookmarks, ...) opens a modal from that row's
// own click handler. The menu used to close from the bubble phase, after the
// handler had run, so the modal captured the menu row as its opener -- a row
// hidden together with the menu. Closing the modal then dropped focus on
// <body>. The menu must close and hand focus back to its trigger BEFORE the
// item action runs. Scalar/attribute assertions only -- no DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

document.body.innerHTML = `
    <button id="tools-btn" aria-haspopup="menu" aria-expanded="false"></button>
    <div id="user-tools-menu" class="hidden" role="menu">
        <button class="user-tools-item" role="menuitem">Notifications</button>
        <button class="user-tools-item" role="menuitem">Audit Logs</button>
    </div>
`;

const { wireVoiceControls } = await import('../../src/js/features/voice/controls.js');
wireVoiceControls();

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('activating a tools-menu item returns focus to the trigger before the action runs', () => {
    const trigger = document.getElementById('tools-btn');
    const menu = document.getElementById('user-tools-menu');
    const items = Array.from(document.querySelectorAll('.user-tools-item'));

    click(trigger);
    assert.equal(menu.classList.contains('hidden'), false, 'trigger opens the menu');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true');

    const item = items[1];
    item.focus();
    // Stand in for the real item handler (PlexiFeatures.show...Modal), which
    // reads document.activeElement as the opener it must restore later.
    let openerSeenByAction = null;
    item.addEventListener('click', () => { openerSeenByAction = document.activeElement; });

    click(item);

    assert.equal(menu.classList.contains('hidden'), true, 'menu closes on activation');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'expanded state clears');
    assert.equal(openerSeenByAction === trigger, true,
        'the action observes the tools trigger as opener, not a row hidden with the menu');
    assert.equal(document.activeElement === trigger, true,
        'focus is not stranded on the hidden menu row');
});
