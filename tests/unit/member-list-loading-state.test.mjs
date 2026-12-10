/**
 * UX regression: #members-list is one shared element and nothing cleared it
 * on a server switch, so while the newly selected server's roster was being
 * fetched the sidebar kept showing the PREVIOUS server's members under the
 * new server's header (or claimed "No members" before the request settled).
 * loadMembers() now paints the current server immediately: its cached roster
 * when there is one, otherwise an explicit loading state. A superseded load
 * must not clear the newer one's loading entry, and a rejected request must
 * settle into the retry panel instead of leaving "Loading members…" forever.
 *
 * Scalar/text/attribute assertions only -- no happy-dom DOM deep-diff.
 */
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

const A = 'srv-a';
const B = 'srv-b';

globalThis.AppState = window.AppState = {
    currentUser: { id: 'user-a' },
    currentServer: { id: A },
    currentChannel: null,
    members: {},
    roles: {},
    relationships: [],
};
globalThis.WebSocketManager = window.WebSocketManager = {
    isConnected: () => false,
    send: () => {},
};
globalThis.WS_OPCODES = window.WS_OPCODES = { REQUEST_GUILD_MEMBERS: 8 };

const toasts = [];
window.showToast = (message, type) => toasts.push({ message: String(message), type });
globalThis.showToast = window.showToast;

globalThis.PlexiAPI = window.PlexiAPI = {
    getRoles: async () => [],
    getServerMembers: async () => [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

function setup() {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list" role="list" aria-live="polite"></div>
        </div>
    `;
    AppState.members = {};
    AppState.roles = {};
    AppState.relationships = [];
    toasts.length = 0;
    return document.getElementById('members-list');
}

const list = () => document.getElementById('members-list');
const member = (id) => ({ user_id: id, username: id, roles: [], presence: { status: 'online' } });
const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

/** One controllable promise per getServerMembers call, in call order. */
function installPendingApi() {
    const calls = [];
    PlexiAPI.getServerMembers = (sid) => {
        let resolve;
        const promise = new Promise((r) => { resolve = r; });
        calls.push({ sid: String(sid), resolve });
        return promise;
    };
    return calls;
}

test('a server switch never leaves the previous roster on screen while loading', async () => {
    setup();
    AppState.currentServer = { id: A };
    AppState.members = { [A]: [member('member-a')] };
    AppState.roles = { [A]: [] };
    window.renderMembersList(A);
    assert.equal(String(list().textContent).includes('member-a'), true, 'A is on screen first');

    const calls = installPendingApi();
    AppState.currentServer = { id: B };
    const loading = window.loadMembers(B);
    await flush();

    assert.equal(calls.length, 1, 'B roster was requested');
    const during = String(list().textContent);
    assert.equal(during.includes('member-a'), false,
        'the previous server roster must be replaced immediately');
    assert.equal(during.includes('Loading members'), true,
        'an explicit loading state explains the wait');
    assert.equal(list().getAttribute('aria-busy'), 'true', 'the list is busy');

    calls[0].resolve([member('member-b')]);
    await loading;

    const after = String(list().textContent);
    assert.equal(after.includes('member-b'), true, 'B roster paints when it arrives');
    assert.equal(after.includes('Loading members'), false, 'the loading state is gone');
    assert.equal(after.includes('member-a'), false, 'A never leaks into B');
    assert.equal(list().getAttribute('aria-busy'), null, 'busy is cleared');
});

test('a cached roster paints immediately while it refreshes', async () => {
    setup();
    AppState.currentServer = { id: B };
    AppState.members = { [B]: [member('cached-b')] };
    AppState.roles = { [B]: [] };

    const calls = installPendingApi();
    const loading = window.loadMembers(B);
    await flush();

    const during = String(list().textContent);
    assert.equal(during.includes('cached-b'), true, 'the cached roster is usable at once');
    assert.equal(during.includes('Loading members'), false,
        'no loading state when there is already something to show');

    calls[0].resolve([member('fresh-b')]);
    await loading;
    assert.equal(String(list().textContent).includes('fresh-b'), true,
        'the refreshed roster replaces the cached one');
});

test('a rejected member request settles into the retry panel', async () => {
    setup();
    AppState.currentServer = { id: B };
    AppState.roles = { [B]: [] };
    PlexiAPI.getServerMembers = async () => { throw new Error('offline'); };

    await window.loadMembers(B);

    const text = String(list().textContent);
    assert.equal(text.includes('Loading members'), false,
        'a rejection must not leave the loading state behind');
    assert.equal(text.includes('Could not load members'), true,
        'the failure is shown as a load error');
    assert.equal(list().querySelector('.member-list-retry') !== null, true,
        'the retry action is offered');
    assert.equal(list().getAttribute('aria-busy'), null, 'busy is cleared');
});

test('a role fetch failure does not wedge the member loading state', async () => {
    setup();
    AppState.currentServer = { id: B };
    PlexiAPI.getRoles = async () => { throw new Error('roles down'); };
    PlexiAPI.getServerMembers = async () => [member('member-b')];

    await window.loadMembers(B);

    const text = String(list().textContent);
    assert.equal(text.includes('member-b'), true,
        'the roster still loads when only the role lookup failed');
    assert.equal(text.includes('Loading members'), false, 'the loading state settled');
});
