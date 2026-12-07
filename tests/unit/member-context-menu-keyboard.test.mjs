// Usability/a11y regression: the server member list's actions menu (View
// Profile, Message, Add Friend, Manage Roles, Kick, Ban, Report) was reachable
// only with a right-click. The row was not focusable and only listened for
// `contextmenu`, so a keyboard user could not open the menu at all -- the
// management actions had no other UI path. A standard SR/user invocation
// (Shift+F10 / the ContextMenu key) on a focusable row must open the menu,
// move focus into it, and Escape must close it and return focus to the row.
//
// Assertions are scalar (attribute strings, class membership, identity checks)
// so the test never deep-diffs a happy-dom DOM object.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const sanitize = await import('../../src/js/ui/sanitize.js');
window.escapeHtml = sanitize.escapeHtml;
window.escapeAttribute = sanitize.escapeAttribute;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';
globalThis.loadAvatarByUserId = () => {};
window.hasPermission = () => false;
window.showToast = () => {};

globalThis.AppState = {
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
globalThis.ContextMenu = ContextMenu;
await import('../../src/js/members.js');

// The singleton's document-level keydown handler (Escape / arrows) is what
// closes the menu and restores focus; install it against a real menu element.
document.body.innerHTML =
    '<div id="context-menu" class="context-menu hidden"><div class="context-menu-items"></div></div>';
ContextMenu.init();

function setupMemberRow() {
    ContextMenu.hide();
    document.getElementById('members-sidebar')?.remove();
    const sidebar = document.createElement('div');
    sidebar.id = 'members-sidebar';
    sidebar.innerHTML =
        '<div class="members-header"><h3>Members</h3></div>' +
        '<div id="members-sidebar-subtitle"></div><div id="members-list"></div>';
    document.body.appendChild(sidebar);
    Object.defineProperty(sidebar, 'clientHeight', { value: 600, configurable: true });

    AppState.members.srv1 = [
        { user_id: 'u-1', username: 'Ada', roles: [], presence: { status: 'online' } },
    ];
    AppState.roles.srv1 = [];
    AppState.relationships = [];
    window.renderMembersList('srv1');
    return document.querySelector('.member-item');
}

function key(target, init) {
    target.dispatchEvent(new window.KeyboardEvent('keydown', {
        bubbles: true, cancelable: true, ...init,
    }));
}

test('a member row opens its actions menu from the ContextMenu key', () => {
    const item = setupMemberRow();
    assert.ok(item, 'a member row rendered');
    assert.equal(item.getAttribute('tabindex'), '0',
        'the row (menu trigger) is keyboard focusable');

    item.focus();
    assert.equal(document.activeElement === item, true, 'the row can take focus');

    key(item, { key: 'ContextMenu' });

    const menu = document.getElementById('context-menu');
    assert.equal(menu.classList.contains('hidden'), false,
        'ContextMenu key opens the member actions menu');
    assert.equal(menu.querySelector('[role="menuitem"]') !== null, true,
        'the opened menu exposes actionable items');
    assert.equal(document.activeElement?.getAttribute('role'), 'menuitem',
        'focus moves into the menu when it opens');

    key(document, { key: 'Escape' });
    assert.equal(menu.classList.contains('hidden'), true, 'Escape closes the menu');
    assert.equal(document.activeElement === item, true,
        'focus returns to the member row that opened the menu');
});

test('Shift+F10 on a member row also opens the actions menu', () => {
    const item = setupMemberRow();
    item.focus();

    key(item, { key: 'F10', shiftKey: true });

    assert.equal(document.getElementById('context-menu').classList.contains('hidden'), false,
        'Shift+F10 opens the member actions menu');
});
