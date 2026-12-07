// Switching servers with an uncached channel list replaces the sidebar with a
// shimmering skeleton while the network fetch is in flight. That state is
// purely visual: without aria-busy on #channel-list, screen-reader users get
// no indication that the list is loading and may read skeletons as content.
// The list must be marked busy while the skeleton is up and clear once the
// fetch settles (and a superseded switch must not clear a newer load's flag).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const list = window.document.createElement('div');
list.id = 'channel-list';
window.document.body.appendChild(list);

globalThis.renderSkeletonChannels = () => '<div class="skeleton skeleton-channel-row"></div>';
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};
window.showToast = () => {};
window.hasPermission = () => false;

await import('../../src/js/ui/dom-loading.js');
const { loadChannels } = await import('../../src/js/modules/servers/parts/server-list.js');
window.selectChannel = async () => {};

const SERVER = '3003';
globalThis.AppState = {
    currentServer: { id: SERVER, name: 'Server', owner_id: 'someone-else', description: '' },
    currentUser: { id: 'user-1' },
    currentChannel: null,
    servers: [],
    channels: {},
    members: {},
    permissions: {},
    messages: {},
    unreadCounts: {},
};
window.AppState = globalThis.AppState;

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('uncached channel load marks the list busy during skeleton and clears it on completion', async () => {
    let settleFetch;
    const pendingFetch = new Promise((resolve) => { settleFetch = resolve; });
    globalThis.PlexiAPI = {
        getServerChannels: async () => {
            await pendingFetch;
            return [{ id: 'c1', name: 'general', channel_type: 'text' }];
        },
    };

    const load = loadChannels(SERVER, false);
    await flush();

    const skeletonVisible = list.querySelectorAll('.skeleton').length > 0;
    assert.equal(skeletonVisible, true, 'the loading skeleton is painted');
    assert.equal(
        list.getAttribute('aria-busy'),
        'true',
        'the loading list must announce aria-busy while the skeleton is visible',
    );

    settleFetch();
    await load;

    assert.equal(
        list.getAttribute('aria-busy'),
        'false',
        'the list must clear aria-busy once the fetch settles',
    );
});

test('a superseded channel load does not clear the newer load busy state', async () => {
    // Two overlapping loads for different servers: the newest wins. Confirm a
    // stale load cannot clear the busy flag owned by the current request.
    const gateA = { release: null, promise: null };
    gateA.promise = new Promise((resolve) => { gateA.release = resolve; });
    const gateB = { release: null, promise: null };
    gateB.promise = new Promise((resolve) => { gateB.release = resolve; });

    let call = 0;
    globalThis.PlexiAPI = {
        getServerChannels: async () => {
            call += 1;
            if (call === 1) await gateA.promise;
            else await gateB.promise;
            return [];
        },
    };
    list.removeAttribute('aria-busy');
    globalThis.AppState.currentServer = { id: 'server-A', name: 'Server A', owner_id: 'x' };

    const loadA = loadChannels('server-A', false);
    await flush();
    assert.equal(list.getAttribute('aria-busy'), 'true', 'first load paints busy skeleton');

    globalThis.AppState.currentServer = { id: 'server-B', name: 'Server B', owner_id: 'x' };
    const loadB = loadChannels('server-B', false);
    await flush();

    gateA.release();
    await loadA;
    assert.equal(
        list.getAttribute('aria-busy'),
        'true',
        'a stale load settling must not clear the newer load busy flag',
    );

    gateB.release();
    await loadB;
    assert.equal(list.getAttribute('aria-busy'), 'false', 'newest load clears busy once it settles');
});
