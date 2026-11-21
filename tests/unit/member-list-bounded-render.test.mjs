// Perf + security regression: a large member roster must not mount one DOM
// node per member. The list now renders only a bounded, keyed window with
// spacers that preserve scroll height, while every value still flows through
// the caller's escaping helpers (createMemberItem is reused unchanged).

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

const BoundedList = window.BoundedList;
const XSS_NAME = '<img src=x onerror="window.__pwned=1">';

function makeMembers(count, withXss = false) {
    const members = [];
    for (let i = 0; i < count; i += 1) {
        members.push({
            user_id: `u-${i}`,
            username: withXss && i === 0 ? XSS_NAME : `user ${i}`,
            roles: [],
            presence: { status: i < count / 2 ? 'online' : 'offline' },
        });
    }
    return members;
}

function setup(members, roles = []) {
    document.body.innerHTML = `
        <div id="members-sidebar" class="members-sidebar">
            <div class="members-header"><h3>Members</h3></div>
            <div id="members-sidebar-subtitle"></div>
            <div id="members-list"></div>
        </div>
    `;
    const sidebar = document.getElementById('members-sidebar');
    Object.defineProperty(sidebar, 'clientHeight', { value: 600, configurable: true });
    AppState.members.srv1 = members;
    AppState.roles.srv1 = roles;
    const list = document.getElementById('members-list');
    window.renderMembersList('srv1');
    return { sidebar, list };
}

test('computeWindow always clamps to the hard mounted-row cap', () => {
    const options = { maxMounted: 50, estimate: 40, buffer: 10, fallbackViewportHeight: 100000 };
    const w = BoundedList.computeWindow(10000, { scrollTop: 200000, clientHeight: 100000 }, options);
    assert.equal(w.renderCount, 50);
    assert.equal(w.endIndex - w.startIndex, 50);
    assert.ok(w.startIndex >= 0 && w.endIndex <= 10000);
    assert.equal(BoundedList.shouldWindow(makeMembers(50), { maxMounted: 50 }), false);
    assert.equal(BoundedList.shouldWindow(makeMembers(51), { maxMounted: 50 }), true);
});

test('large roster mounts only a bounded window, with spacers and guards intact', () => {
    const members = makeMembers(800, true);
    const { sidebar, list } = setup(members);

    const rows = list.querySelectorAll('.member-item');
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);

    const top = list.querySelector('.bounded-list-spacer-top');
    const bottom = list.querySelector('.bounded-list-spacer-bottom');
    assert.ok(top && bottom, 'both spacers preserve scroll height');
    assert.equal(parseFloat(top.style.height), 0, 'window starts at the top');
    assert.ok(parseFloat(bottom.style.height) > 0, 'off-screen rows are accounted for');

    // Visible content is the real head of the roster, in the original order.
    assert.equal(rows[0].dataset.userId, 'u-0');
    assert.match(list.textContent, /Online — 400/);
    assert.equal(sidebar.querySelector('.members-header h3').textContent, 'Members — 800');

    // XSS guards were not weakened: the hostile username is text, not markup.
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.ok(list.textContent.includes(XSS_NAME), 'payload survives only as escaped text');
    assert.ok(!list.innerHTML.includes('<img src=x'), 'raw markup is not present in the sink');
});

test('scroll swaps a keyed window, keeps the cap, and restores scroll position', async () => {
    const { sidebar, list } = setup(makeMembers(800));

    const firstNode = list.querySelector('.member-item');
    const firstId = firstNode.dataset.userId;

    // A sub-row scroll must not rebuild the DOM (same keyed node retained).
    sidebar.scrollTop = 20;
    sidebar.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();
    assert.ok(list.querySelector('.member-item') === firstNode, 'unchanged key keeps its node');

    // A large scroll moves the slice; keys stay unique and rows stay bounded.
    sidebar.scrollTop = 12000;
    sidebar.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();

    assert.equal(sidebar.scrollTop, 12000, 'scroll position is restored after the swap');
    const ids = [...list.querySelectorAll('.member-item')].map((el) => el.dataset.userId);
    assert.ok(ids.length > 0 && ids.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(ids[0], firstId, 'a different slice of the roster is mounted');
    assert.equal(new Set(ids).size, ids.length, 'no member is mounted twice');

    const keys = [...list.querySelectorAll('[data-bounded-key]')].map((el) => el.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'row keys stay unique across a swap');
    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 2, 'spacers survive a swap');
});

test('small rosters keep the full, identical render (no spacers, all guards)', () => {
    const members = makeMembers(3, true);
    members[0].roles = ['mod'];
    const roles = [{ id: 'mod', name: 'Moderators', color: '#ff0000', hoist: true, position: 1 }];
    const { list } = setup(members, roles);

    assert.equal(list.querySelectorAll('.bounded-list-spacer').length, 0, 'no windowing for small lists');
    assert.equal(list.querySelectorAll('.member-item').length, 3, 'every member still renders');
    const text = String(list.textContent);
    assert.match(text, /Moderators — 1/);
    assert.match(text, /Offline — 1/);
    assert.equal(list.querySelectorAll('img').length, 0);
    assert.equal(list.querySelectorAll('[onerror]').length, 0);
    assert.ok(text.includes(XSS_NAME), 'hostile username renders as escaped text only');
});
