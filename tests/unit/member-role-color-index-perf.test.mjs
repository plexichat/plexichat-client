// Perf + correctness regression for the per-member role-colour lookup in
// renderMembersList()/getMemberRoleColor().
//
// Before: for every mounted member the code ran two linear .includes() scans of
// member.roles for EVERY server role, then sorted the matched roles by position
// — O(serverRoles x rolesPerMember) plus a per-member hierarchy sort. On a
// large server with many roles that dominates a member-list pass.
//
// After: one value-keyed Map of the current server's coloured roles is built
// per renderMembersList() call; each member is resolved in O(rolesPerMember)
// lookups with no per-member sort. The index is rebuilt from AppState on every
// render (BoundedList keeps only this render's createItem on scroll), so it can
// never serve stale / cross-user data. getSafeRoleColor's strict #RRGGBB gate
// and every escaping guard stay exactly where they were.
//
// The before/after traversal counters are getters on the role-id arrays, so the
// numbers are deterministic (no timing flake).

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
    currentServer: { id: 'srv1' },
    currentUser: { id: 'me' },
    members: {},
    roles: {},
    relationships: [],
};

await import('../../src/js/ui/bounded-list.js');
await import('../../src/js/members.js');

const safeColor = (color) =>
    typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '';

/** Array Proxy counting numeric-index reads (what includes/for-of perform). */
function countedRoles(ids, counter) {
    return new Proxy(ids, {
        get(target, prop, receiver) {
            if (typeof prop === 'string' && /^\d+$/.test(prop)) counter.n += 1;
            return Reflect.get(target, prop, receiver);
        },
    });
}

function render() {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3></h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
    window.renderMembersList('srv1');
}

function nameEl(userId) {
    const rows = Array.from(document.querySelectorAll('.member-item'));
    const row = rows.find((el) => el.dataset.userId === userId);
    return row && row.querySelector('.member-name');
}

/** Normalise a hex colour the same way happy-dom normalises element.style. */
function renderedHex(hex) {
    const probe = document.createElement('span');
    probe.style.color = hex;
    return probe.style.color;
}

test('role colour lookup is indexed once per render, not rescanned per member', () => {
    const MEMBERS = 60;   // below BoundedList's cap: every row is mounted
    const SERVER_ROLES = 40;
    const ROLES_PER_MEMBER = 12;

    const serverRoles = Array.from({ length: SERVER_ROLES }, (_, i) => ({
        id: `role-${i}`,
        name: `Role ${i}`,
        color: '#00aabb',
        position: SERVER_ROLES - i,
    }));
    // No member role id ever matches a server role, so the old .includes() had
    // to scan the whole id array for every role and never short-circuited.
    const plainRoles = Array.from({ length: ROLES_PER_MEMBER }, (_, i) => `plain-${i}`);
    const members = Array.from({ length: MEMBERS }, (_, i) => ({
        user_id: `m-${i}`,
        username: `Member ${i}`,
        presence: { status: 'online' },
        roles: plainRoles,
    }));

    // --- Before: the exact old algorithm over the same data, with its own
    // counter so it cannot perturb the measurement of the real code. ---
    const oldCounter = { n: 0 };
    for (const member of members) {
        const ids = countedRoles(member.roles, oldCounter);
        const matched = serverRoles
            .filter((r) => ids.includes(r.id) || ids.includes(String(r.id)))
            .sort((a, b) => (b.position || 0) - (a.position || 0));
        for (const role of matched) {
            const c = safeColor(role.color);
            if (c && c !== '#000000' && c !== '#99aab5') break;
        }
    }
    const oldReads = oldCounter.n;
    assert.equal(oldReads, MEMBERS * SERVER_ROLES * 2 * ROLES_PER_MEMBER,
        'old code scanned the full (members x roles x rolesPerMember) product');

    // --- After: the real renderMembersList under test. ---
    const newCounter = { n: 0 };
    AppState.currentServer = { id: 'srv1' };
    AppState.roles.srv1 = serverRoles;
    AppState.members.srv1 = members.map((m) => ({
        ...m,
        roles: countedRoles(m.roles, newCounter),
    }));

    render();
    const newReads = newCounter.n;
    assert.equal(newReads, MEMBERS * ROLES_PER_MEMBER,
        `new code reads each member role id once (got ${newReads}; old used ${oldReads})`);
    assert.ok(oldReads / Math.max(1, newReads) >= SERVER_ROLES * 2,
        `linear speedup ${oldReads} -> ${newReads} (< ${SERVER_ROLES * 2}x)`);
    assert.ok(document.querySelectorAll('.member-item').length === MEMBERS,
        'all members still render with the indexed path');
});

test('highest-positioned coloured role wins; defaults skipped; ids coerce; ties stable', () => {
    AppState.currentServer = { id: 'srv1' };
    AppState.roles.srv1 = [
        { id: 'low', name: 'Low', color: '#11aa00', position: 1 },
        { id: 'high', name: 'High', color: '#ff0000', position: 100 },
        { id: 'black', name: 'Black', color: '#000000', position: 200 },
        { id: 'default', name: 'Default', color: '#99aab5', position: 300 },
        { id: 'invalid', name: 'Bad', color: 'red;background:url(x)', position: 400 },
        { id: 42, name: 'Numeric', color: '#0000ff', position: 50 },
        { id: 'tie-a', name: 'Tie A', color: '#111111', position: 5 },
        { id: 'tie-b', name: 'Tie B', color: '#222222', position: 5 },
    ];
    AppState.members.srv1 = [
        { user_id: 'winner', username: 'W', roles: ['low', 'high', 'black', 'default', 'invalid', 42], presence: { status: 'online' } },
        { user_id: 'numstr', username: 'N', roles: ['42'], presence: { status: 'online' } },
        { user_id: 'tied', username: 'T', roles: ['tie-b', 'tie-a'], presence: { status: 'online' } },
        { user_id: 'none', username: 'X', roles: ['black', 'default', 'invalid'], presence: { status: 'online' } },
    ];
    render();

    assert.equal(nameEl('winner').style.color, renderedHex('#ff0000'),
        'highest non-default, non-black, valid colour wins');
    assert.equal(nameEl('numstr').style.color, renderedHex('#0000ff'),
        'string member id still matches a numeric role id');
    assert.equal(nameEl('tied').style.color, renderedHex('#111111'),
        'equal positions keep original server-role order (stable sort)');
    assert.ok(nameEl('none').style.color === '',
        'black / default / invalid colours never colour the name');
});

test('colour index is rebuilt each render — no stale or cross-server role data', () => {
    AppState.currentServer = { id: 'srv1' };
    AppState.roles.srv1 = [{ id: 'r1', name: 'R', color: '#ff0000', position: 1 }];
    AppState.members.srv1 = [
        { user_id: 'a', username: 'A', roles: ['r1'], presence: { status: 'online' } },
    ];
    render();
    assert.equal(nameEl('a').style.color, renderedHex('#ff0000'));

    // Same server, role colour changed: a fresh render must pick the new colour.
    AppState.roles.srv1 = [{ id: 'r1', name: 'R', color: '#00ff00', position: 1 }];
    render();
    assert.equal(nameEl('a').style.color, renderedHex('#00ff00'),
        'no stale colour from the previous render');

    // Switch servers: the index must come from the current server's roles only.
    AppState.currentServer = { id: 'srv2' };
    AppState.roles.srv2 = [{ id: 'r1', name: 'R', color: '#0000ff', position: 1 }];
    AppState.members.srv2 = [
        { user_id: 'a', username: 'A', roles: ['r1'], presence: { status: 'online' } },
    ];
    window.renderMembersList('srv2');
    const srvRow = Array.from(document.querySelectorAll('.member-item'))
        .find((el) => el.dataset.userId === 'a');
    assert.equal(srvRow.querySelector('.member-name').style.color, renderedHex('#0000ff'),
        'cross-server switch uses the current server\'s roles, not cached ones');
});

test('colour gate and escaping are unchanged on the indexed path', () => {
    const XSS = '<img src=x onerror="globalThis.__roleColorPwned=1">';
    AppState.currentServer = { id: 'srv1' };
    AppState.roles.srv1 = [
        { id: 'r1', name: XSS, color: 'red;background-image:url(https://evil.example/x)', position: 1 },
    ];
    AppState.members.srv1 = [
        { user_id: 'x', username: XSS, roles: ['r1'], presence: { status: 'online' } },
    ];
    render();

    const list = document.getElementById('members-list');
    assert.ok(list.querySelectorAll('img').length === 0, 'no injected <img>');
    assert.ok(list.querySelectorAll('[onerror]').length === 0, 'no injected handler');
    assert.ok(list.innerHTML.includes('&lt;img'), 'hostile names stay escaped text');
    const style = nameEl('x').getAttribute('style') || '';
    assert.ok(!style.includes('url(') && !style.includes('background'),
        'injected CSS never reaches the inline style');
    assert.equal(globalThis.__roleColorPwned, undefined);
});
