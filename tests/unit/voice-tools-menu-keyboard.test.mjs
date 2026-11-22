import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;

function buildMenu() {
    document.body.innerHTML = `
        <button id="mic-btn"></button>
        <button id="deafen-btn"></button>
        <button id="tools-btn" aria-haspopup="true" aria-expanded="false"></button>
        <div id="user-tools-menu" class="hidden" role="menu">
            <button class="user-tools-item" role="menuitem">Notifications</button>
            <button class="user-tools-item" role="menuitem">Audit Logs</button>
            <button class="user-tools-item" role="menuitem">Bookmarks</button>
            <button class="user-tools-item" role="menuitem">Scheduled Messages</button>
        </div>
    `;
    return {
        trigger: document.getElementById('tools-btn'),
        menu: document.getElementById('user-tools-menu'),
        items: Array.from(document.querySelectorAll('.user-tools-item')),
    };
}

const key = (k) => new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });

const { wireVoiceControls } = await import('../../src/js/features/voice/controls.js');

test('user tools menu is keyboard operable: focus moves in, arrows navigate, Escape closes', () => {
    const { trigger, menu, items } = buildMenu();
    wireVoiceControls();

    // Baseline: trigger exposes state; menu starts closed.
    assert.equal(trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(menu.classList.contains('hidden'), true);

    // Opening via the trigger reveals the menu and flips aria-expanded.
    trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(menu.classList.contains('hidden'), false, 'menu visible after trigger click');
    assert.equal(trigger.getAttribute('aria-expanded'), 'true', 'aria-expanded true while open');

    // Focus must land on the first menuitem so arrow keys have a starting point.
    assert.equal(document.activeElement === items[0], true, 'focus moves to first menuitem on open');

    // ArrowDown / ArrowUp rove across menuitems.
    document.dispatchEvent(key('ArrowDown'));
    assert.equal(document.activeElement === items[1], true, 'ArrowDown focuses second menuitem');
    document.dispatchEvent(key('ArrowUp'));
    assert.equal(document.activeElement === items[0], true, 'ArrowUp focuses first menuitem');
    document.dispatchEvent(key('End'));
    assert.equal(document.activeElement === items[items.length - 1], true, 'End focuses last menuitem');

    // Escape closes the menu, flips aria-expanded and returns focus to trigger.
    document.dispatchEvent(key('Escape'));
    assert.equal(menu.classList.contains('hidden'), true, 'Escape hides menu');
    assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'aria-expanded false after Escape');
    assert.equal(document.activeElement === trigger, true, 'focus returns to trigger after Escape');
});
