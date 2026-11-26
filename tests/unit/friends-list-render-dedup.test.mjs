// Perf regression: renderFriendsList() rebuilt every sidebar row on every
// scheduled call, even when the derived roster / request / blocked model was
// unchanged. Repeated relationship, DM and live-update frames that leave the
// model alone therefore re-parsed and re-appended every row for nothing. The
// strip is a pure function of the derived model plus the self-item state, so an
// identical repaint must append nothing. This test counts container
// appendChild calls (scalars only) and never deep-diffs happy-dom DOM objects
// (512 MB OOM in this repo).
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
globalThis.requestAnimationFrame = (cb) => { cb(); return null; };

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

function incoming(id) {
    return { user_id: id, status: 'pending_incoming', username: `User ${id}`, message: 'hi' };
}
function blocked(id) {
    return { user_id: id, status: 'blocked', username: `Blocked ${id}` };
}

function harness(relationships, dmChannels = []) {
    invalidateFriendListModel();
    document.body.innerHTML = '<div id="channel-list"></div>';
    const list = document.getElementById('channel-list');
    AppState.relationships = relationships;
    AppState.dmChannels = dmChannels;
    AppState.currentUser = { id: 'me', username: 'Me' };
    AppState.currentChannel = { channel_type: 'text' };
    let appends = 0;
    const original = list.appendChild.bind(list);
    list.appendChild = (node) => { appends += 1; return original(node); };
    return { list, get appends() { return appends; } };
}

test('an unchanged model does not rebuild the request/blocked strip', () => {
    const rels = [incoming('a'), incoming('b'), blocked('c')];
    const h = harness(rels);
    renderFriendsList();
    assert.ok(h.appends > 0, 'first render appends the strip');
    const firstRequest = h.list.querySelector('.friend-request');
    const firstAppends = h.appends;

    // Same model objects, same current user/channel: an identical repaint.
    renderFriendsList();
    assert.equal(h.appends, firstAppends, 'identical model must not re-append any row');
    assert.equal(h.list.querySelector('.friend-request'), firstRequest,
        'request rows are reused, not rebuilt');
    assert.equal(h.list.querySelectorAll('.friend-request').length, 2, 'request rows unchanged');
    assert.equal(h.list.querySelectorAll('.friend-item').length, 4,
        'row count unchanged (2 requests + 1 blocked + self item)');
});

test('a real model change rebuilds the strip exactly once', () => {
    const h = harness([incoming('a'), blocked('c')]);
    renderFriendsList();
    assert.equal(h.list.querySelectorAll('.friend-request').length, 1, 'baseline request row');
    const baseline = h.appends;

    // A structural change replaces the entry object (as handleRelationshipAdd
    // does), which changes the fingerprint and must rebuild the strip.
    AppState.relationships = [incoming('a'), incoming('b'), blocked('c')];
    renderFriendsList();
    assert.ok(h.appends > baseline, 'a model change appends rows again');
    assert.equal(h.list.querySelectorAll('.friend-request').length, 2, 'new request row mounted');
});

test('an externally cleared strip is rebuilt', () => {
    const h = harness([incoming('a')]);
    renderFriendsList();
    assert.ok(h.appends > 0, 'baseline mount');
    h.list.innerHTML = '';
    const afterClear = h.appends;
    renderFriendsList();
    assert.ok(h.appends > afterClear, 'a cleared strip cannot reuse the memoized key');
    assert.equal(h.list.querySelectorAll('.friend-request').length, 1, 'request row restored');
});
