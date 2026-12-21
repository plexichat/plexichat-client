// Perf regression for the active-row flag in renderMembersList().
//
// Before: after the row model was built the render ran
//   const rowIndexById = new Map(rows.map((row, index) => [row, index]));
// over the WHOLE row model just so createItem could answer
// `rowIndexById.get(row) === activeRowIndex` for the mounted window
// (BoundedList mounts at most MAX_MOUNTED_ROWS = 120 rows). On a 50k-member
// roster that is 50k two-element arrays plus a 50k-entry Map allocated on every
// roster/presence/role repaint, even though only a window is ever queried.
// After: the active row object is resolved once from the already-computed
// index and compared by identity (`row === activeRow`), so the render allocates
// no roster-sized index at all.
//
// The counter is a Map subclass installed only around the render call: it
// records the size of every Map constructed while the render runs, which is
// deterministic (no timing flake). On the old code the row index shows up as a
// Map with one entry per roster row; on the new code the largest Map is the
// bounded window's node map.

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

function roster(count, options = {}) {
    return Array.from({ length: count }, (_, i) => ({
        user_id: `m-${i}`,
        username: `Member ${i}`,
        presence: { status: i % 2 ? 'online' : 'offline' },
        roles: [],
    })).filter((member) => member.user_id !== options.skip);
}

function memberRows() {
    return Array.from(document.querySelectorAll('#members-list .member-item'));
}

/** Record the size of every Map constructed while fn() runs. */
function mapSizesDuring(fn) {
    const RealMap = globalThis.Map;
    const sizes = [];
    class CountingMap extends RealMap {
        constructor(...args) {
            super(...args);
            sizes.push(this.size);
        }
    }
    globalThis.Map = CountingMap;
    try {
        fn();
    } finally {
        globalThis.Map = RealMap;
    }
    return sizes;
}

test('render does not index the whole roster just to flag the active row', () => {
    const MEMBERS = 4000;
    mountSidebar();
    AppState.members.srv1 = roster(MEMBERS);
    AppState.roles.srv1 = [];

    const sizes = mapSizesDuring(() => window.renderMembersList('srv1'));
    const largest = sizes.reduce((max, size) => Math.max(max, size), 0);

    // The old row index held one entry per row (roster + headers); the only
    // Maps a render needs are bounded by the mounted window / role count.
    assert.ok(largest < 1000,
        `no roster-sized Map is built per render (largest Map: ${largest} for ${MEMBERS} members)`);
});

test('the retained active member still owns the sole Tab stop', () => {
    mountSidebar();
    AppState.members.srv1 = roster(30);
    window.renderMembersList('srv1');

    const target = memberRows().find((row) => row.dataset.userId === 'm-5');
    assert.ok(target, 'the member row is mounted');
    target.focus();
    window.renderMembersList('srv1');

    const stops = memberRows().filter((row) => row.tabIndex === 0);
    assert.equal(stops.length, 1, 'exactly one row is a Tab stop');
    assert.equal(stops[0].dataset.userId, 'm-5', 'the retained active member keeps it');

    // A retained id that left the roster falls back to the first member row
    // (the stale-safe resolver), never to zero stops.
    AppState.members.srv1 = roster(30, { skip: 'm-5' });
    window.renderMembersList('srv1');
    const fallbackStops = memberRows().filter((row) => row.tabIndex === 0);
    assert.equal(fallbackStops.length, 1, 'the stale id cannot leave zero stops');
    assert.equal(fallbackStops[0].dataset.userId, memberRows()[0].dataset.userId,
        'falls back to the first member row');
});
