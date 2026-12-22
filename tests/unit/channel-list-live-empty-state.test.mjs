// The live channel sidebar is rendered by parts/server-list.js (published as
// window.renderChannelList); the legacy modules/servers/channels.js renderer
// that the empty-state test covers is not imported by the running app. The
// live renderer never had the "No channels yet" panel: a server with zero
// channels showed only the "Channels" header, with no explanation and no way
// to tell a settled empty server from one still loading. It also released the
// aria-busy flag unconditionally, so any repaint during an in-flight load
// could claim emptiness. These tests pin the settled-empty, in-flight and
// failed states of the live renderer. Scalar/attribute assertions only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const SERVER = 'srv-live-empty';
const list = window.document.createElement('div');
list.id = 'channel-list';
window.document.body.appendChild(list);

globalThis.renderSkeletonChannels = () => '<div class="skeleton skeleton-channel-row"></div>';
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;
globalThis.cacheChannels = async () => {};
window.showToast = () => {};
window.hasPermission = () => false;
window.selectChannel = async () => {};

globalThis.AppState = {
    channels: {},
    unreadCounts: {},
    currentServer: { id: SERVER, owner_id: 'someone-else', name: 'Server' },
    currentUser: { id: 'user-1' },
    currentChannel: null,
    servers: [],
    members: {},
    permissions: {},
    messages: {},
};
window.AppState = globalThis.AppState;

await import('../../src/js/ui/dom-loading.js');
const { loadChannels, renderChannelList } = await import(
    '../../src/js/modules/servers/parts/server-list.js'
);

const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function reset() {
    list.innerHTML = '';
    list.removeAttribute('aria-busy');
    delete list._channelErrorRenderKey;
    globalThis.AppState.channels = {};
    globalThis.AppState.currentChannel = null;
}

function installApi(getServerChannels) {
    globalThis.getCachedChannels = async () => [];
    globalThis.PlexiAPI = { getServerChannels };
    window.PlexiAPI = globalThis.PlexiAPI;
}

test('a settled empty channel list explains itself, announces politely and offers the action', async () => {
    reset();
    installApi(async () => []);
    let opened = 0;
    window.openCreateChannelModal = () => { opened += 1; };

    await loadChannels(SERVER, false);

    const text = String(list.textContent || '');
    assert.equal(text.includes('No channels yet'), true,
        `expected an explanatory empty state, got ${JSON.stringify(text)}`);
    assert.equal(text.includes('server admin'), true,
        'the empty state says why there are no channels');
    const status = list.querySelector('[role="status"]');
    assert.ok(status, 'the empty state is a polite status region');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'the settled list is not busy');
    const action = list.querySelector('.pcx-empty-state-action');
    assert.ok(action, 'the empty state offers the create action');
    action.click();
    assert.equal(opened, 1, 'the action opens the create-channel modal');
});

test('a repaint during an in-flight load is never painted as an empty server', async () => {
    reset();
    let settleFetch;
    const pending = new Promise((resolve) => { settleFetch = resolve; });
    installApi(async () => { await pending; return []; });

    const load = loadChannels(SERVER, false);
    await flush();

    assert.equal(list.getAttribute('aria-busy'), 'true', 'the skeleton load is busy');

    // A gateway event / mute repaint can land mid-request.
    renderChannelList(SERVER);
    const duringText = String(list.textContent || '');
    assert.equal(duringText.includes('No channels yet'), false,
        'must not claim the server is empty before the request settles');
    assert.equal(duringText.includes('Loading channels'), true,
        'the mid-flight repaint keeps an explicit loading state');
    assert.equal(list.getAttribute('aria-busy'), 'true', 'still busy while the load is in flight');

    settleFetch();
    await load;

    assert.equal(list.getAttribute('aria-busy'), 'false', 'settling releases the busy flag');
    assert.equal(String(list.textContent || '').includes('No channels yet'), true,
        'once the request settles empty, the empty state explains it');
});

test('a failed channel load keeps the retryable alert instead of the empty state', async () => {
    reset();
    installApi(async () => ({ error: { message: 'offline' } }));

    await loadChannels(SERVER, false);

    const text = String(list.textContent || '');
    assert.equal(list.querySelector('[role="alert"]') !== null, true, 'failure is an alert region');
    assert.equal(text.includes('Could not load channels'), true);
    assert.equal(text.includes('No channels yet'), false,
        'a failed fetch must never be presented as an empty server');
    assert.ok(list.querySelector('.channel-list-retry'), 'retry action is present');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy cleared when the request settles');
});
