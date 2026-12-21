// Perf regression for the flat member row model in renderMembersList().
//
// Before: the render allocated one wrapper object AND formatted one
// `member:<id>` key string for EVERY member of the whole roster before handing
// the model to BoundedList. BoundedList mounts at most MAX_MOUNTED_ROWS (120)
// rows, so a 50k-member roster paid 50k wrappers and 50k key strings on every
// roster/presence/role repaint just to throw them away (and the GC churn that
// followed). After: a member row IS the member object, headers are marked with
// a private symbol, and the key / active-row index are derived only for the
// mounted window.
//
// The counters are deterministic (no wall-clock): a getter on each member's
// user_id counts every id read (the old eager key template read all of them,
// the lazy key reads only the mounted rows), and the row model retained on
// list.__boundedList is inspected for the old wrapper shape.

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
    roles: { srv1: [] },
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

/** Roster whose user_id reads are counted (the eager key template read one per member). */
function countingRoster(count) {
    const reads = { userId: 0 };
    const members = Array.from({ length: count }, (_, i) => {
        const member = {
            username: `Member ${i}`,
            presence: { status: i % 2 ? 'online' : 'offline' },
            roles: [],
        };
        Object.defineProperty(member, 'user_id', {
            enumerable: true,
            get() {
                reads.userId += 1;
                return `m-${i}`;
            },
        });
        return member;
    });
    return { members, reads };
}

function renderWith(members, roles = []) {
    mountSidebar();
    AppState.members.srv1 = members;
    AppState.roles.srv1 = roles;
    window.renderMembersList('srv1');
    return document.getElementById('members-list');
}

test('the row model holds the roster rows themselves, not a wrapper + key per member', () => {
    const MEMBERS = 4000;
    const { members } = countingRoster(MEMBERS);
    const list = renderWith(members);

    const items = list.__boundedList.items;
    // 4000 members + the Online and Offline headers.
    assert.equal(items.length, MEMBERS + 2, 'one row per member plus two headers');

    // The old model was [{ type: 'member', member, key }, ...] per member.
    const wrappers = items.filter(
        (item) => item && item.type === 'member' && item.member && typeof item.key === 'string',
    );
    assert.equal(wrappers.length, 0, 'no per-member wrapper rows');

    // Every roster member appears in the model by identity (no copies).
    const roster = new Set(members);
    assert.equal(items.filter((item) => roster.has(item)).length, MEMBERS,
        'every member is retained in the row model as itself');
});

test('keys are formatted only for the mounted window, not the whole roster', () => {
    const MEMBERS = 4000;
    const { members, reads } = countingRoster(MEMBERS);
    const list = renderWith(members);

    const mounted = list.querySelectorAll('.member-item').length;
    assert.ok(mounted > 0 && mounted <= window.BoundedList.MAX_MOUNTED_ROWS,
        `only a bounded window is mounted (${mounted})`);

    // The old pushMembers() read member.user_id once per roster member while
    // building keys; getKey + createMemberItem read it again for each mounted
    // row, so the new total is bounded by the mounted window.
    assert.ok(reads.userId <= 2 * window.BoundedList.MAX_MOUNTED_ROWS + 10,
        `id reads stay inside the mounted window (read ${reads.userId} for ${MEMBERS} members)`);
    assert.ok(reads.userId < MEMBERS / 4,
        `far fewer ids are read than the roster holds (${reads.userId} << ${MEMBERS})`);
});

test('header-marked rows stay distinguishable from members with header-like fields', () => {
    // The old model wrapped members, so a member carrying type/label/color/key
    // could never be mistaken for a header. The new model stores the member
    // object itself, so the header marker must not be forgeable by payload.
    const hostile = {
        user_id: 'evil',
        username: 'Evil',
        presence: { status: 'online' },
        roles: [],
        type: 'header',
        label: 'FORGED HEADER',
        color: '#ff0000',
        key: 'header:forged',
    };
    const list = renderWith([hostile, ...countingRoster(10).members]);

    const item = list.querySelector('.member-item[data-user-id="evil"]');
    assert.ok(item, 'the hostile member is mounted as a member row');
    const headers = [...list.querySelectorAll('.members-header')].map((h) => h.textContent);
    assert.ok(!headers.some((text) => text.includes('FORGED HEADER')),
        `no forged header is rendered (${headers.join(' | ')})`);
});

test('the active member keeps the sole Tab stop across role headers', () => {
    const roles = [
        { id: 'r0', name: 'Admin', color: '#ff0000', position: 3, hoist: true },
        { id: 'r1', name: 'Mod', color: '#00ff00', position: 2, hoist: true },
    ];
    const members = Array.from({ length: 40 }, (_, i) => ({
        user_id: `m-${i}`,
        username: `Member ${i}`,
        presence: { status: i % 2 ? 'online' : 'offline' },
        roles: i % 2 ? [`r${i % 2}`] : [],
    }));
    const list = renderWith(members, roles);

    const target = list.querySelector('.member-item[data-user-id="m-7"]');
    assert.ok(target, 'the member row is mounted');
    target.focus();
    window.renderMembersList('srv1');

    const stops = [...list.querySelectorAll('.member-item')].filter((row) => row.tabIndex === 0);
    assert.equal(stops.length, 1, 'exactly one row is a Tab stop');
    assert.equal(stops[0].dataset.userId, 'm-7', 'the retained active member keeps it');

    // A retained id that left the roster falls back to the first member row,
    // which sits after the role headers - the index must count them.
    AppState.members.srv1 = members.filter((member) => member.user_id !== 'm-7');
    window.renderMembersList('srv1');
    const fallback = [...list.querySelectorAll('.member-item')].filter((row) => row.tabIndex === 0);
    assert.equal(fallback.length, 1, 'the stale id cannot leave zero stops');
    assert.equal(fallback[0] === list.querySelector('.member-item'), true, 'falls back to the first member row');
});
