// Perf regression: the friends sidebar used to mount one DOM node per
// relationship/DM with no ceiling. A server-controlled roster of N friends
// produced N `.friend-item` nodes on every rebuild, so a large (or hostile)
// roster made render work grow without bound. The fix caps each section's
// mounted rows and exposes an accessible "Show more" affordance that reveals
// the remainder in bounded chunks. This test counts nodes only (never
// deep-diffs happy-dom objects, which OOMs under the capped heap wrapper).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
// The sidebar rebuilds on the next frame; run it synchronously so the render
// path is exercised inside this harness.
globalThis.requestAnimationFrame = (callback) => { callback(); return null; };

window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => {};
window.getCachedRelationships = async () => [];
globalThis.getCachedRelationships = async () => [];
globalThis.cacheRelationships = async () => {};
globalThis.getAvatarColor = () => '#000';
globalThis.getAvatarInitials = (n) => String(n).charAt(0).toUpperCase();
globalThis.loadAvatarByUserId = () => {};
globalThis.AppState = {
    relationships: [],
    dmChannels: [],
    currentUser: { id: 'me', username: 'Me' },
    currentServer: null,
    currentChannel: { channel_type: 'text' },
};
globalThis.PlexiAPI = { getRelationships: async () => [] };

const { renderFriendsList } = await import('../../src/js/friends/index.js');
const { invalidateFriendListModel } = await import('../../src/js/friends/lists/derive.js');

function roster(count, owner = 'me') {
    const rows = [];
    for (let i = 0; i < count; i += 1) {
        rows.push({
            user_id: `${owner}-u-${i}`,
            status: 'friend',
            username: `${owner} friend ${i}`,
            presence: { status: 'online' },
        });
    }
    return rows;
}

function render(count, owner = 'me') {
    invalidateFriendListModel();
    document.body.innerHTML = '<div id="channel-list"></div>';
    AppState.relationships = roster(count, owner);
    AppState.dmChannels = [];
    AppState.currentUser = { id: owner, username: owner };
    renderFriendsList();
    return document.getElementById('channel-list');
}

test('mounted friend rows stay bounded as the roster grows', () => {
    const small = render(200);
    const large = render(1000);

    const smallRows = small.querySelectorAll('.friend-item').length;
    const largeRows = large.querySelectorAll('.friend-item').length;

    // Bound: adding 800 more friends must not add 800 more DOM rows. Before the
    // fix these were 200 and 1000 (unbounded, linear in roster size); after the
    // fix both are capped and therefore equal.
    assert.ok(smallRows > 0, 'some friends render');
    assert.ok(largeRows <= smallRows,
        `mounted rows must stay bounded as input grows (200 -> ${smallRows}, 1000 -> ${largeRows})`);
    assert.ok(largeRows <= 150,
        `a 1000-friend roster must not mount 1000 rows, got ${largeRows}`);
});

test('an accessible show-more affordance reveals the remainder in bounded chunks', () => {
    const list = render(1000);
    const more = list.querySelector('.friend-section-show-more');
    assert.ok(more, 'a show-more affordance exists for the overflow');
    assert.equal(more.tagName, 'BUTTON', 'the affordance is a real button');
    assert.ok(more.textContent.trim().length > 0, 'the button has a visible label');
    assert.ok(more.getAttribute('aria-label'), 'the button has an accessible name');

    // Initial rows are bounded; clicking reveals one bounded chunk, not all
    // 1000 at once.
    const before = list.querySelectorAll('.friend-item').length;
    more.click();
    const after = list.querySelectorAll('.friend-item').length;
    assert.ok(after > before, 'clicking reveals more rows');
    assert.ok(after - before <= 150, `each reveal stays bounded, added ${after - before}`);
});

test('account-switch isolation is preserved by the bounded render', () => {
    const alice = render(1000, 'alice');
    const aliceText = alice.textContent;
    assert.match(aliceText, /alice friend 0/);
    assert.doesNotMatch(aliceText, /bob friend/);

    const bob = render(4, 'bob');
    const bobText = bob.textContent;
    assert.match(bobText, /bob friend 0/);
    assert.doesNotMatch(bobText, /alice friend/, "no other account's rows leak");
});
