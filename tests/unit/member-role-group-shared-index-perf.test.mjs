// Perf regression for the hoisted-role grouping loop in renderMembersList().
//
// The loop used to build a Set of the member's role ids and then scan every
// hoisted role, reading `role.id` (and `String(role.id)`) again for each
// member: O(online x hoistedRoles) role visits plus one Set allocation per
// online member, over the whole roster on every render. The render now builds
// ONE lookup from role id (raw and string form) to hoisted-role index per
// render and scans only the member's own role ids: O(online x rolesPerMember)
// with no per-member allocation.
//
// The traversal counter is a getter on each hoisted role's `id`, so the
// before/after numbers are deterministic (no timing flake). Matching rules are
// unchanged: SameValueZero on the raw id or its string form, first hoisted
// role wins, and non-array legacy role values keep the includes() path.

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

globalThis.AppState = {
    // Null keeps buildRoleColorIndex()/getMemberRoleColor() out of the way so
    // the counter measures ONLY the hoisted-role grouping loop under test.
    currentServer: null,
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

function mountSidebar() {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3></h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
}

function listText() {
    return String(document.getElementById('members-list').textContent);
}

/** Hoisted roles whose `id` getter counts every read. */
function countedHoistedRoles(count, counter) {
    return Array.from({ length: count }, (_, i) => {
        const id = `hoist-${i}`;
        return {
            name: `Group ${i}`,
            color: '',
            hoist: true,
            position: count - i,
            get id() {
                counter.n += 1;
                return id;
            },
        };
    });
}

test('grouping visits hoisted roles once per render, not once per member', () => {
    const HOISTED = 24;
    const MEMBERS = 300;
    const ROLES_PER_MEMBER = 10;

    // No member role id ever matches a hoisted id, so the old loop had to
    // examine every hoisted role for every member.
    const memberRoles = Array.from({ length: ROLES_PER_MEMBER }, (_, i) => `plain-${i}`);
    const members = Array.from({ length: MEMBERS }, (_, i) => ({
        user_id: `m-${i}`,
        username: `Member ${i}`,
        presence: { status: 'online' },
        roles: memberRoles,
    }));

    mountSidebar();

    // --- Before: the exact old per-member Set + hoisted scan, over its own
    // counted role stubs so it cannot perturb the measurement below. ---
    const oldCounter = { n: 0 };
    const oldRoles = countedHoistedRoles(HOISTED, oldCounter);
    for (const member of members) {
        const roleIds = new Set(member.roles);
        for (const role of oldRoles) {
            if (roleIds.has(role.id) || roleIds.has(String(role.id))) break;
        }
    }
    const oldReads = oldCounter.n;
    assert.equal(oldReads, MEMBERS * HOISTED * 2,
        'old code visited every hoisted role for every member');

    // --- After: the real renderMembersList path. ---
    const newCounter = { n: 0 };
    AppState.roles.srv1 = countedHoistedRoles(HOISTED, newCounter);
    AppState.members.srv1 = members;
    window.renderMembersList('srv1');
    const newReads = newCounter.n;

    assert.ok(newReads <= HOISTED * 4,
        `hoisted role reads are O(hoisted roles) (got ${newReads} for ${HOISTED} roles)`);
    assert.ok(oldReads / Math.max(1, newReads) >= MEMBERS / 4,
        `role visits no longer scale with the roster: ${oldReads} -> ${newReads}`);
    assert.match(listText(), /Online — 300/);
});

test('the online/offline split reads each member presence once', () => {
    const MEMBERS = 400;
    mountSidebar();
    AppState.roles.srv1 = [];

    const makeMembers = (counter) => Array.from({ length: MEMBERS }, (_, i) => {
        const member = { user_id: `p-${i}`, username: `P ${i}`, roles: [] };
        Object.defineProperty(member, 'presence', {
            enumerable: true,
            get() {
                counter.n += 1;
                return i % 2 ? { status: 'online' } : { status: 'offline' };
            },
        });
        return member;
    });

    // Before: two filter() passes, each re-reading every member's presence.
    const oldCounter = { n: 0 };
    const oldMembers = makeMembers(oldCounter);
    oldMembers.filter((m) => m.presence?.status === 'online'
        || m.presence?.status === 'idle' || m.presence?.status === 'dnd');
    oldMembers.filter((m) => !m.presence || m.presence.status === 'offline'
        || m.presence.status === 'invisible');
    // The two old filter() passes re-read presence for every member (and once
    // more per short-circuited comparison), so the baseline is several reads
    // per member.
    assert.equal(oldCounter.n, 1800,
        `old code re-read presence across two filter passes (${MEMBERS} members, half online)`);

    // After: one indexed pass. Stub the mount so createMemberItem() cannot add
    // its own (bounded, window-only) presence reads to the count.
    const newCounter = { n: 0 };
    AppState.members.srv1 = makeMembers(newCounter);
    const realRender = window.BoundedList.render;
    window.BoundedList.render = () => ({ windowed: true });
    try {
        window.renderMembersList('srv1');
    } finally {
        window.BoundedList.render = realRender;
    }
    assert.equal(newCounter.n, MEMBERS, 'each member presence is read exactly once');
});

test('first matching hoisted role still wins across id types', () => {
    mountSidebar();

    // Numeric role id matching a string member role id (and vice versa).
    AppState.roles.srv1 = [
        { id: 42, name: 'Numeric', color: '', hoist: true, position: 5 },
    ];
    AppState.members.srv1 = [
        { user_id: 'a', username: 'a', roles: ['42'], presence: { status: 'online' } },
    ];
    window.renderMembersList('srv1');
    assert.match(listText(), /Numeric — 1/);

    // Two hoisted roles whose ids stringify to the same key: the FIRST hoisted
    // role still owns the match (the shared bucket keeps the old behaviour).
    AppState.roles.srv1 = [
        { id: 7, name: 'RawFirst', color: '', hoist: true, position: 9 },
        { id: '7', name: 'StringSecond', color: '', hoist: true, position: 8 },
    ];
    AppState.members.srv1 = [
        { user_id: 'b', username: 'b', roles: ['7'], presence: { status: 'online' } },
    ];
    window.renderMembersList('srv1');
    assert.match(listText(), /RawFirst — 1/);
    assert.match(listText(), /StringSecond — 1/);
});

test('non-array legacy role values keep the includes() path', () => {
    mountSidebar();
    AppState.roles.srv1 = [
        { id: 'legacy', name: 'Legacy', color: '', hoist: true, position: 1 },
    ];
    AppState.members.srv1 = [
        { user_id: 'l', username: 'l', roles: 'legacy', presence: { status: 'online' } },
    ];
    window.renderMembersList('srv1');
    assert.match(listText(), /Legacy — 1/);
});

test('prototype-like hoisted ids group safely instead of blanking the list', () => {
    mountSidebar();
    AppState.roles.srv1 = [
        { id: '__proto__', name: 'Proto', color: '', hoist: true, position: 1 },
    ];
    AppState.members.srv1 = [
        { user_id: 'p', username: 'p', roles: ['__proto__'], presence: { status: 'online' } },
    ];
    assert.doesNotThrow(() => window.renderMembersList('srv1'));
    assert.match(listText(), /Proto — 1/);
});

test('the shared index is rebuilt each render (no stale grouping)', () => {
    mountSidebar();
    AppState.members.srv1 = [
        { user_id: 'x', username: 'x', roles: ['r1'], presence: { status: 'online' } },
    ];
    AppState.roles.srv1 = [
        { id: 'r1', name: 'One', color: '', hoist: true, position: 1 },
    ];
    window.renderMembersList('srv1');
    assert.match(listText(), /One — 1/);

    AppState.roles.srv1 = [
        { id: 'r2', name: 'Two', color: '', hoist: true, position: 1 },
    ];
    window.renderMembersList('srv1');
    assert.ok(!listText().includes('One —'), 'stale group is gone');
    assert.match(listText(), /Online — 1/, 'the member is ungrouped under the new roles');
});
