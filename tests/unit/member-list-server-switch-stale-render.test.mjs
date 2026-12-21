// Usability regression: loadMembers(serverId) awaited getServerMembers(serverId)
// and then called renderMembersList(serverId) unconditionally. The member
// sidebar is a single shared #members-list element, so a late response for a
// server the user already left painted that abandoned server's roster over the
// newly selected one. A superseded request for the same server (A -> B -> A)
// had the same problem: the oldest response arrived last and won. Only a
// response for the still-active request and server may paint. The generation
// token is a module-local request number (not cached user data), so it stays
// clean across same-tab account switches, and no user-facing string is added.
//
// Scalar/boolean assertions only (rendered member ids) -- no happy-dom DOM
// deep-diff.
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
globalThis.PlexiAPI = window.PlexiAPI = {};
globalThis.showToast = window.showToast = () => {};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');
const loadMembers = window.loadMembers;

// Capture only the member ids handed to the list renderer. Stubbing the
// renderer keeps the assertions scalar and avoids any DOM deep-diff. Rows may
// be { type: 'member', member } wrappers or the member entries themselves
// (the roster renderer keeps the member objects to avoid a per-row wrapper),
// so unwrap defensively instead of pinning one shape.
const renders = [];
const memberOf = (row) => (row && row.type === 'member' ? row.member : row);
window.BoundedList.render = (_el, rows) => {
    renders.push(rows.map(memberOf)
        .filter((m) => m && (m.user_id || m.id))
        .map((m) => String(m.user_id ?? m.id)));
};
window.BoundedList.dispose = () => {};

function reset() {
    renders.length = 0;
    AppState.currentUser = { id: 'user-a' };
    AppState.currentServer = { id: A };
    AppState.members = {};
    AppState.roles = { [A]: [], [B]: [] };
    AppState.relationships = [];
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
}

/** One controllable promise per getServerMembers call, in call order. */
function installApi() {
    const calls = [];
    globalThis.PlexiAPI = window.PlexiAPI = {
        getServerMembers: (sid) => {
            let resolve;
            const promise = new Promise((r) => { resolve = r; });
            calls.push({ sid: String(sid), resolve });
            return promise;
        },
    };
    return calls;
}

const member = (id) => ({ user_id: id, username: id, roles: [], presence: { status: 'online' } });
const flush = () => new Promise((r) => { setTimeout(r, 0); });

test('a member fetch that lands after the server was switched away must not render', async () => {
    reset();
    const calls = installApi();

    const loadA = loadMembers(A);
    await flush(); // let loadRolesForMembers yield and reach getServerMembers
    assert.equal(calls.length, 1, 'members for A were requested');
    // User switches to B while A's request is still in flight.
    AppState.currentServer = { id: B };
    calls[0].resolve([member('member-a')]);
    await loadA;

    assert.equal(renders.some((ids) => ids.includes('member-a')), false,
        'the abandoned server roster must not paint into the shared sidebar');
});

test('a superseded member request for the same server must not render twice', async () => {
    reset();
    const calls = installApi();

    const first = loadMembers(A);       // A, pending (oldest)
    await flush();
    AppState.currentServer = { id: B };
    const second = loadMembers(B);      // B, settles now (newest)
    await flush();
    assert.equal(calls.length, 2);
    calls[1].resolve([member('member-b')]);
    await second;

    AppState.currentServer = { id: A }; // back to A -- no new getServerMembers call
    calls[0].resolve([member('member-a')]);
    await first;

    assert.equal(renders.some((ids) => ids.includes('member-b')), true,
        'the current server still renders normally');
    assert.equal(renders.some((ids) => ids.includes('member-a')), false,
        'the oldest request is stale even though the server id matches again');
});

test('a member response landing after an account switch must not paint', async () => {
    reset();
    const calls = installApi();

    const loadA = loadMembers(A);
    await flush();
    assert.equal(calls.length, 1);
    // Same-tab account switch: new user, old account's server context cleared.
    AppState.currentUser = { id: 'user-b' };
    AppState.currentServer = null;
    AppState.members = {};
    AppState.roles = {};
    calls[0].resolve([member('member-a')]);
    await loadA;

    assert.equal(renders.some((ids) => ids.includes('member-a')), false,
        'account A roster must not leak into account B');
});
