// Perf + correctness regression for loadMembers' presence enrichment.
//
// Before: every member ran a linear `.find()` over the whole relationship
// list, so loading a large roster was O(members x relationships). With 50k
// members and 10k relationships that is 500M comparisons on a server switch.
// After: one value-keyed Map index is built per load, so enrichment is
// O(members + relationships). The index is a local, per-call value — nothing
// is cached across loads, so a relationship change or account switch can never
// serve stale/cross-user presence. All render escaping stays untouched.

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
window.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.sanitizeCssColor = sanitize.sanitizeCssColor;
globalThis.getAvatarColor = () => '#5865f2';
globalThis.loadAvatarByUserId = () => {};
globalThis.WS_OPCODES = { REQUEST_GUILD_MEMBERS: 1 };
globalThis.WebSocketManager = { isConnected: () => false, send: () => {} };
globalThis.PlexiAPI = {
    getRoles: async () => [],
    getServerMembers: async () => ({ items: [] }),
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

globalThis.AppState = {
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    currentUserStatus: undefined,
    members: {},
    roles: { srv1: [] },
    relationships: [],
};

async function load(members, relationships) {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3></h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
    AppState.relationships = relationships;
    AppState.members = {};
    AppState.roles = { srv1: [] };
    PlexiAPI.getServerMembers = async () => ({ items: members });
    await window.loadMembers('srv1');
}

test('presence enrichment touches each relationship once, not once per member', async () => {
    const MEMBERS = 600;
    const RELS = 600;
    let reads = 0;

    const members = Array.from({ length: MEMBERS }, (_, i) => ({
        user_id: `m-${i}`,
        username: `member ${i}`,
        roles: [],
    }));
    // No relationship id ever matches a member id, so the old `.find()` scanned
    // the whole relationship list for every member. Counting a getter on
    // `user_id` makes the number of traversals deterministic (no timing flake).
    const relationships = Array.from({ length: RELS }, (_, i) => {
        const rel = { presence: { status: 'online' } };
        Object.defineProperty(rel, 'user_id', {
            enumerable: true,
            get() {
                reads += 1;
                return `r-${i}`;
            },
        });
        return rel;
    });

    // Before/after baseline: the exact old algorithm over equivalent plain
    // objects (so it does not perturb the counter used for the new code).
    const plain = relationships.map((_, i) => ({ user_id: `r-${i}` }));
    let oldReads = 0;
    for (const member of members) {
        plain.find((r) => {
            oldReads += 1;
            return String(r.user_id) === String(member.user_id);
        });
    }
    assert.equal(oldReads, MEMBERS * RELS, 'old code scanned the full product');

    await load(members, relationships);

    assert.equal(reads, RELS,
        `new code read each relationship once (got ${reads}); old code used ${oldReads}`);
    assert.ok(oldReads / Math.max(1, reads) >= MEMBERS,
        `linear speedup over the old product scan: ${oldReads} -> ${reads}`);
    assert.equal(AppState.members.srv1.length, MEMBERS, 'the whole roster still loads');
});

test('enrichment keeps first-match-wins, self status, and fresh per-load data', async () => {
    const rel = (id, status) => ({ user_id: id, presence: { status } });
    const members = [
        { user_id: 'a', username: 'A' },
        { user_id: 'b', username: 'B' },
        { user_id: 'me', username: 'Me' },
        { user_id: 'none', username: 'None' },
    ];

    await load(members, [rel('a', 'dnd'), rel('a', 'online'), rel('b', 'idle')]);
    let cached = AppState.members.srv1;
    assert.equal(cached[0].presence.status, 'dnd', 'first relationship for an id wins, like .find()');
    assert.equal(cached[1].presence.status, 'idle');
    assert.equal(cached[2].presence.status, 'online', 'self uses local status, not relationship');
    assert.equal(cached[3].presence, undefined, 'no relationship leaves presence unset');

    // A second load with different relationships must rebuild the index: no
    // stale presence, no cross-load/cross-user carry-over.
    await load(members, [rel('a', 'offline'), rel('b', 'dnd')]);
    cached = AppState.members.srv1;
    assert.equal(cached[0].presence.status, 'offline', 'no stale presence from the previous load');
    assert.equal(cached[1].presence.status, 'dnd');
    assert.equal(cached[3].presence, undefined);
});

test('prototype-like ids cannot grant or inherit presence across users', async () => {
    const members = [
        { user_id: '__proto__', username: 'Hostile' },
        { user_id: 'normal', username: 'Normal' },
    ];
    await load(members, [{ user_id: '__proto__', presence: { status: 'dnd' } }]);

    assert.equal(AppState.members.srv1[0].presence.status, 'dnd');
    assert.equal(AppState.members.srv1[1].presence, undefined,
        'an unrelated member does not inherit the prototype-like entry');
});

test('hostile names and presence still render as inert text', async () => {
    const XSS = '<img src=x onerror="window.__pwned=1">';
    const members = [
        { user_id: 'x', username: XSS, roles: [] },
        { user_id: 'y', username: 'Crafted status', roles: [] },
    ];
    await load(members, [
        { user_id: 'x', presence: { status: 'online' } },
        { user_id: 'y', presence: { status: XSS } },
    ]);

    const list = document.getElementById('members-list');
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.ok(list.textContent.includes(XSS), 'hostile username survives only as escaped text');
    assert.ok(!list.innerHTML.includes('<img src=x'), 'raw markup is not in the sink');
    assert.equal(list.querySelector('.presence-dot').className, 'presence-dot online',
        'the rendered row keeps only the whitelisted presence token');
});
