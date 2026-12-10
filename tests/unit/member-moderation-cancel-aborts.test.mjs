// UX regression: Kick/Ban in the member actions menu asked for an optional
// reason with window.prompt() but never checked for cancellation. prompt()
// returns null on Cancel/Esc, and `reason || null` collapsed that to a
// null reason and called the API anyway -- so backing out of the dialog
// still irreversibly kicked/banned the member. Cancelling the reason
// prompt must abort the moderation action; confirming it (even with an
// empty reason) must proceed exactly as before.
//
// The ban flow had the mirror-image bug in its next dialog: it asked
// "Delete messages from the last 7 days?" and sent delete_message_days=7 on
// OK, but the server rejects any non-zero value (message purge on ban is not
// supported), so answering Yes made the ban fail; Cancel still banned. The
// dialog is now a real ban confirmation, Cancel aborts, and the request never
// asks for a purge.
// Assertions are scalar (API call counts/args) -- no DOM deep-diff.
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
window.hasPermission = () => true;
window.showToast = () => {};
globalThis.WebSocketManager = { isConnected: () => false, send: () => {} };
globalThis.WS_OPCODES = { REQUEST_GUILD_MEMBERS: 8 };

let promptAnswer = null;
let confirmAnswer = false;
globalThis.prompt = () => promptAnswer;
globalThis.confirm = () => confirmAnswer;

const calls = { kick: [], ban: [] };
globalThis.PlexiAPI = {
    kickMember: async (serverId, userId, reason) => {
        calls.kick.push({ serverId, userId, reason });
        return {};
    },
    banMember: async (serverId, userId, reason, deleteDays) => {
        calls.ban.push({ serverId, userId, reason, deleteDays });
        return {};
    },
    getServerMembers: async () => ({ items: [] }),
    getRoles: async () => [],
};

globalThis.AppState = {
    currentServer: { id: 'srv1', owner_id: 'me' },
    currentUser: { id: 'me' },
    members: { srv1: [{ user_id: 'u-1', username: 'Ada', roles: [], presence: { status: 'online' } }] },
    roles: { srv1: [] },
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
const { default: ContextMenu } = await import('../../src/js/ui/context-menu.js');
globalThis.ContextMenu = ContextMenu;
await import('../../src/js/members.js');

document.body.innerHTML =
    '<div id="context-menu" class="context-menu hidden"><div class="context-menu-items"></div></div>' +
    '<div id="members-sidebar"><div id="members-list"></div></div>';
ContextMenu.init();

const settle = () => new Promise((r) => setImmediate(r));

function openMenuAndClick(label) {
    // A successful kick/ban reloads the roster (here: empty), so reset the
    // cached row and rebuild the sidebar before each invocation.
    AppState.members.srv1 = [{ user_id: 'u-1', username: 'Ada', roles: [], presence: { status: 'online' } }];
    document.getElementById('members-sidebar')?.remove();
    const sidebar = document.createElement('div');
    sidebar.id = 'members-sidebar';
    sidebar.innerHTML =
        '<div class="members-header"><h3>Members</h3></div>' +
        '<div id="members-sidebar-subtitle"></div><div id="members-list"></div>';
    document.body.appendChild(sidebar);
    Object.defineProperty(sidebar, 'clientHeight', { value: 600, configurable: true });
    window.renderMembersList('srv1');
    const item = document.querySelector('.member-item');
    assert.ok(item, 'a member row rendered');
    item.dispatchEvent(new window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const row = Array.from(document.querySelectorAll('.context-menu-item'))
        .find((el) => el.querySelector('.context-menu-label')?.textContent === label);
    assert.ok(row, `the ${label} menu item is present`);
    row.click();
}

test('cancelling the kick reason prompt does not kick the member', async () => {
    calls.kick.length = 0;
    promptAnswer = null; // Cancel / Esc
    openMenuAndClick('Kick');
    await settle();
    assert.equal(calls.kick.length, 0, 'prompt cancel must abort the kick');
});

test('cancelling the ban reason prompt does not ban the member', async () => {
    calls.ban.length = 0;
    promptAnswer = null; // Cancel / Esc
    confirmAnswer = false;
    openMenuAndClick('Ban');
    await settle();
    assert.equal(calls.ban.length, 0, 'prompt cancel must abort the ban');
});

test('confirming the kick reason prompt still kicks with that reason', async () => {
    calls.kick.length = 0;
    promptAnswer = 'spam';
    openMenuAndClick('Kick');
    await settle();
    assert.equal(calls.kick.length, 1, 'a confirmed kick proceeds once');
    assert.equal(calls.kick[0].reason, 'spam');
});

test('confirming with an empty ban reason still bans with a null reason', async () => {
    calls.ban.length = 0;
    promptAnswer = '';
    confirmAnswer = true;
    openMenuAndClick('Ban');
    await settle();
    assert.equal(calls.ban.length, 1, 'an empty (but confirmed) reason still bans');
    assert.equal(calls.ban[0].reason, null);
    assert.equal(calls.ban[0].deleteDays, 0, 'the ban never requests a message purge');
});

test('cancelling the ban confirmation does not ban', async () => {
    calls.ban.length = 0;
    promptAnswer = 'spam';
    confirmAnswer = false; // Cancel on the ban confirmation
    openMenuAndClick('Ban');
    await settle();
    assert.equal(calls.ban.length, 0, 'a cancelled confirmation must abort the ban');
});
