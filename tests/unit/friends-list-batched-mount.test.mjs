// Perf regression: the friends sidebar used to append every header and row to
// the live #channel-list one at a time. A capped rebuild still mounts around a
// hundred nodes, and each live append invalidates style/layout for the list.
// The strip is now assembled in a DocumentFragment and handed to the container
// in one insertion. happy-dom expands a fragment into per-child appends
// internally, so this test records what the container is *given* (the fragment
// and its size at call time) rather than happy-dom's internal expansion, and
// checks mounted content with scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { Window } from 'happy-dom';

register(new URL('./extensionless-imports.mjs', import.meta.url));

const window = new Window({ url: 'https://localhost/' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
// The sidebar rebuild is coalesced onto the next frame; run it synchronously
// so the render path is exercised inside this harness.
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

const { renderFriendsList, FRIEND_SECTION_ROW_CAP } = await import('../../src/js/friends/index.js');
const { invalidateFriendListModel } = await import('../../src/js/friends/lists/derive.js');

function roster(count) {
    const rows = [];
    for (let i = 0; i < count; i += 1) {
        rows.push({
            user_id: `u-${i}`,
            status: 'friend',
            username: `Friend ${i}`,
            presence: { status: 'online' },
        });
    }
    return rows;
}

function harness(relationships) {
    invalidateFriendListModel();
    document.body.innerHTML = '<div id="channel-list"></div>';
    const list = document.getElementById('channel-list');
    AppState.relationships = relationships;
    AppState.dmChannels = [];
    AppState.currentUser = { id: 'me', username: 'Me' };
    AppState.currentChannel = { channel_type: 'text' };
    // Record the node type and child count *at hand-off time*: a fragment is
    // emptied by insertion, and happy-dom then appends each child itself.
    const appends = [];
    const appendChild = list.appendChild.bind(list);
    list.appendChild = (node) => {
        appends.push({ nodeType: node.nodeType, children: node.childElementCount });
        return appendChild(node);
    };
    const inserts = [];
    const insertBefore = list.insertBefore.bind(list);
    list.insertBefore = (node, ref) => {
        inserts.push({ nodeType: node.nodeType, children: node.childElementCount });
        return insertBefore(node, ref);
    };
    return { list, appends, inserts };
}

test('the whole sidebar strip is handed to the container as one fragment', () => {
    const ROSTER = FRIEND_SECTION_ROW_CAP * 2 + 50;
    const { list, appends } = harness(roster(ROSTER));
    renderFriendsList();

    // First hand-off is the complete strip: Add Friend, self row, a section
    // header, the bounded row prefix and the show-more button. Before the
    // batching change each of those was appended individually.
    assert.equal(appends[0].nodeType, 11, 'first container mutation is a DocumentFragment');
    assert.equal(
        appends[0].children,
        FRIEND_SECTION_ROW_CAP + 6,
        'the fragment carries the entire strip (add-friend, self, header, prefix, show-more, 2 empty states)',
    );
    assert.equal(list.querySelectorAll('.friend-item').length, FRIEND_SECTION_ROW_CAP + 1);
});

test('the batched mount preserves sidebar order and the show-more chunking', () => {
    const { list, inserts } = harness(roster(FRIEND_SECTION_ROW_CAP + 5));
    renderFriendsList();

    const children = [...list.children];
    assert.ok(children[0].classList.contains('add-friend-btn'), 'Add Friend row is first');
    assert.ok(children[1].classList.contains('self-item'), 'self row follows');
    assert.ok(children[2].classList.contains('empty-state'),
        'the empty requests state precedes the first populated section');
    assert.ok(children[3].classList.contains('channel-category'), 'section header follows');
    assert.equal(children[3].textContent, `Direct Messages — ${FRIEND_SECTION_ROW_CAP + 5}`);
    assert.ok(children[children.length - 2].classList.contains('friend-section-show-more'),
        'show-more affordance follows the mounted rows');
    assert.ok(children[children.length - 1].classList.contains('empty-state'),
        'the empty blocked state is last');

    // Revealing the remainder is still one batched insert of the remaining
    // rows, not five separate inserts.
    const before = list.querySelectorAll('.friend-item').length;
    children[children.length - 2].click();
    assert.equal(inserts[0].nodeType, 11, 'show-more inserts a DocumentFragment');
    assert.equal(inserts[0].children, 5, 'the fragment carries exactly the remaining rows');
    assert.equal(list.querySelectorAll('.friend-item').length, before + 5,
        'exactly the remaining rows are revealed');
});
