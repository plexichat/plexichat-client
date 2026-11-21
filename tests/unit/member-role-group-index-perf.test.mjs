// Perf regression for the hoisted-role grouping loop in renderMembersList().
//
// Before: for every online member the loop ran member.roles.includes() once or
// twice for EVERY hoisted role — O(online x hoistedRoles x rolesPerMember)
// index scans per render, over the full roster (the windowed DOM only caps
// mounted nodes, this loop still walks every online member). On a large server
// with many hoisted roles that is the dominant cost of a member-list pass.
//
// After: one value-keyed Set is built per member from the CURRENT roster entry
// and consulted with Set.has() — O(online x (rolesPerMember + hoistedRoles)).
//
// The traversal counter is a getter on each role-id array's numeric indices,
// so the before/after numbers are deterministic (no timing flake). Set.has()
// uses the same SameValueZero match as Array.prototype.includes(), and
// hoistedRoles is still visited in order, so first-match-wins is unchanged.
// The index is built fresh on every render from current AppState (no stale /
// cross-user data), and every escaping guard stays exactly where it was.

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
    // Null so getMemberRoleColor short-circuits and never touches member.roles;
    // the counter then measures ONLY the grouping loop under test.
    currentServer: null,
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

/** Array Proxy that counts numeric-index reads (what includes/Set iteration do). */
function countedRoles(ids, counter) {
    return new Proxy(ids, {
        get(target, prop, receiver) {
            if (typeof prop === 'string' && /^\d+$/.test(prop)) counter.n += 1;
            return Reflect.get(target, prop, receiver);
        },
    });
}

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

test('grouping indexes each member once, not once per hoisted role', () => {
    const HOISTED = 24;
    const ROLES_PER_MEMBER = 30;
    const MEMBERS = 300;

    const hoistedRoles = Array.from({ length: HOISTED }, (_, i) => ({
        id: `hoist-${i}`,
        name: `Group ${i}`,
        color: '',
        hoist: true,
        position: HOISTED - i,
    }));
    // No member role id ever matches a hoisted id: the old .includes() had to
    // scan every element of member.roles for every hoisted role.
    const roleIds = Array.from({ length: ROLES_PER_MEMBER }, (_, i) => `plain-${i}`);
    const plainMembers = Array.from({ length: MEMBERS }, (_, i) => ({
        user_id: `m-${i}`,
        username: `Member ${i}`,
        presence: { status: 'online' },
        roles: roleIds,
    }));

    mountSidebar();

    // --- Before: the exact old predicate loop over the same data, with its
    // own counter so it cannot perturb the measurement of the real code. ---
    const oldCounter = { n: 0 };
    for (const member of plainMembers) {
        const ids = countedRoles(member.roles, oldCounter);
        for (const role of hoistedRoles) {
            if (ids.includes(role.id) || ids.includes(String(role.id))) break;
        }
    }
    const oldReads = oldCounter.n;
    assert.equal(oldReads, MEMBERS * HOISTED * ROLES_PER_MEMBER * 2,
        'old code scanned the full (online x hoisted x roles) product');

    // --- After: the real renderMembersList under test. ---
    const newCounter = { n: 0 };
    AppState.roles.srv1 = hoistedRoles;
    AppState.members.srv1 = plainMembers.map((m) => ({
        ...m,
        roles: countedRoles(m.roles, newCounter),
    }));

    window.renderMembersList('srv1');
    const newReads = newCounter.n;

    assert.equal(newReads, MEMBERS * ROLES_PER_MEMBER,
        `new code reads each member role id once (got ${newReads}; old used ${oldReads})`);
    assert.ok(oldReads / Math.max(1, newReads) >= HOISTED,
        `linear speedup ${oldReads} -> ${newReads} (< ${HOISTED}x)`);
    // All 300 members are online but none match a hoisted role: one ungrouped
    // bucket, exactly as before.
    assert.match(listText(), /Online — 300/);
});

test('first matching hoisted role still wins and the index is rebuilt each render', () => {
    AppState.currentServer = null;
    mountSidebar();

    AppState.roles.srv1 = [
        { id: 'r1', name: 'First', color: '', hoist: true, position: 10 },
        { id: 'r2', name: 'Second', color: '', hoist: true, position: 9 },
    ];
    AppState.members.srv1 = [
        { user_id: 'a', username: 'alice', roles: ['r2', 'r1'], presence: { status: 'online' } },
        { user_id: 'b', username: 'bob', roles: ['r2'], presence: { status: 'online' } },
        { user_id: 'c', username: 'carol', roles: [], presence: { status: 'online' } },
    ];

    window.renderMembersList('srv1');
    // hoistedRoles order wins over member.roles order, exactly like the old loop.
    assert.match(listText(), /First — 1/);
    assert.match(listText(), /Second — 1/);
    assert.match(listText(), /Online — 1/);

    // A roster change must rebuild the index: no stale group from the prior pass.
    AppState.roles.srv1 = [
        { id: 'r2', name: 'Second', color: '', hoist: true, position: 9 },
    ];
    window.renderMembersList('srv1');
    assert.ok(!listText().includes('First —'), 'stale group is gone');
    assert.match(listText(), /Second — 2/);

    // Value-keyed coercion is preserved (numeric role id matches string member id).
    AppState.roles.srv1 = [
        { id: 42, name: 'Numeric', color: '', hoist: true, position: 1 },
    ];
    AppState.members.srv1 = [
        { user_id: 'n', username: 'nate', roles: ['42'], presence: { status: 'online' } },
    ];
    window.renderMembersList('srv1');
    assert.match(listText(), /Numeric — 1/);
});

test('escaping guards are untouched on the indexed grouping path', () => {
    const XSS = '<img src=x onerror="globalThis.__roleGroupPwned=1">';
    AppState.currentServer = null;
    mountSidebar();
    AppState.roles.srv1 = [
        { id: 'r', name: XSS, color: '', hoist: true, position: 1 },
    ];
    AppState.members.srv1 = [
        { user_id: 'x', username: XSS, roles: ['r'], presence: { status: 'online' } },
    ];

    window.renderMembersList('srv1');
    const list = document.getElementById('members-list');
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
    assert.ok(list.innerHTML.includes('&lt;img'));
    assert.equal(globalThis.__roleGroupPwned, undefined);
});
