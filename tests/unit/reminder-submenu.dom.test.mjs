// The message context menu gains a "Remind me" submenu: the parent row opens
// the nested presets (In 1 hour / Tomorrow / Next week) and choosing one
// routes the matching preset to PlexiFeatures.addReminderFromMessage.
// ContextMenu itself previously had no submenu support, so this also pins
// the generic children behaviour: parent activation opens children instead
// of running a handler, and a child activation runs the child's handler.
//
// Assertions are scalar (row labels, dispatch arguments, class flags).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
Object.defineProperty(window, 'innerHeight', { value: 720, configurable: true });
window.escapeHtml = (value) => String(value ?? '');
window.escapeAttribute = (value) => String(value ?? '');

await import('../../src/js/ui/context-menu.js');
const ContextMenu = window.ContextMenu;
const { getMessageContextMenuItems } = await import(
    '../../src/js/features/context-menu.js'
);

const reminderCalls = [];
globalThis.PlexiFeatures = {
    addReminderFromMessage: (message, preset) => reminderCalls.push({ message, preset }),
    addBookmarkFromMessage: () => {},
    showForwardModal: () => {},
    showEnhancedReportModal: () => {},
};

function mountMenu() {
    document.body.innerHTML = `
        <div id="context-menu" class="context-menu hidden">
            <div class="context-menu-items"></div>
        </div>
    `;
    const el = document.getElementById('context-menu');
    Object.defineProperty(el, 'offsetWidth', { value: 200, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 180, configurable: true });
    ContextMenu.element = el;
    ContextMenu._isOpen = false;
    ContextMenu._cachedKey = null;
    ContextMenu._cachedContainer = null;
    return el;
}

function rows() {
    return Array.from(
        ContextMenu.element.querySelectorAll('.context-menu-item:not(.loading-item)'),
    );
}

function rowByLabel(label) {
    return rows().find((row) => row.textContent.includes(label));
}

test('the Remind me parent opens the three presets as a submenu', () => {
    mountMenu();
    reminderCalls.length = 0;
    const message = { id: 'msg-submenu-1', content: 'ping me later' };
    ContextMenu.show(10, 10, getMessageContextMenuItems(message));

    const parent = rowByLabel('Remind me');
    assert.ok(parent, 'Remind me row is rendered');
    assert.equal(parent.classList.contains('has-submenu'), true, 'parent is marked as a submenu');
    assert.equal(parent.getAttribute('aria-haspopup'), 'menu');

    parent.click();

    const labels = rows().map((row) => row.textContent.trim());
    assert.deepEqual(labels, ['In 1 hour', 'Tomorrow', 'Next week']);
    assert.equal(reminderCalls.length, 0, 'opening the submenu posts nothing');
});

test('choosing Tomorrow dispatches the tomorrow preset for the message', () => {
    mountMenu();
    reminderCalls.length = 0;
    const message = { id: 'msg-submenu-2', content: 'ping me tomorrow' };
    ContextMenu.show(10, 10, getMessageContextMenuItems(message));

    rowByLabel('Remind me').click();
    rowByLabel('Tomorrow').click();

    assert.equal(reminderCalls.length, 1);
    assert.equal(reminderCalls[0].message, message);
    assert.equal(reminderCalls[0].preset, 'tomorrow');
});

test('a plain item beside a submenu still runs its own handler', () => {
    mountMenu();
    reminderCalls.length = 0;
    let bookmarked = 0;
    globalThis.PlexiFeatures.addBookmarkFromMessage = () => { bookmarked += 1; };
    const message = { id: 'msg-submenu-3', content: 'both actions' };
    ContextMenu.show(10, 10, getMessageContextMenuItems(message));

    rowByLabel('Bookmark').click();

    assert.equal(bookmarked, 1);
    assert.equal(reminderCalls.length, 0);
});
