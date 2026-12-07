/* global setImmediate */
// Regression: switching servers is an async multi-request operation (permissions,
// channels, members), but selectServer had no in-flight guard and no loading
// feedback. The server-rail controls stayed interactive, so a rapid second click
// fired a whole duplicate round of requests while the old server's messages
// remained on screen with no spinner. Assertions are scalar / boolean only --
// counters and attribute strings -- with no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.history = { pushState() {} };
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};
globalThis.loadMembers = async () => {};
globalThis.autoOpenLastChat = async () => {};
globalThis.renderSkeletonChannels = () => '';
globalThis.loadMessages = async () => {};
globalThis.PlexiAPI = {};
window.showToast = () => {};
window.hasPermission = () => false;
window.MobileManager = { updateActiveNav() {} };
window.renderSkeletonChannels = globalThis.renderSkeletonChannels;

// The shared loading helper installs window.renderSpinner / showElementLoading.
await import('../../src/js/ui/dom-loading.js');
const { selectServer } = await import('../../src/js/modules/servers/parts/server-list.js');
// Imported parts rebind this global; keep channel selection inert in this test.
window.selectChannel = async () => {};

const SERVER_A = '1001';
const SERVER_B = '2002';

function mount() {
    document.body.innerHTML = `
        <div id="server-list">
            <div class="server-item home" data-server="home"></div>
            <div class="server-item" data-server-id="${SERVER_A}"></div>
            <div class="server-item" data-server-id="${SERVER_B}"></div>
        </div>
        <div id="channel-header"><h2>Old server</h2></div>
        <div id="channel-list"></div>
        <div id="members-sidebar"><div id="members-sidebar-subtitle"></div></div>
        <button id="server-settings-btn"></button>
        <button id="add-dm-btn"></button>
        <button id="channel-header-menu-btn"></button>
        <button id="mobile-members-btn"></button>
        <div id="content-title">#old-channel</div>
        <div id="content-subtitle"></div>
        <div id="welcome-screen"></div>
        <div id="messages-list"><div class="stale-message">old server body</div></div>
        <div id="message-input-container"></div>
    `;
}

function setupState(userId = 'user-1') {
    globalThis.AppState = {
        currentUser: { id: userId },
        currentServer: null,
        currentChannel: { id: 'old-channel' },
        servers: [
            { id: SERVER_A, name: 'Server A', owner_id: 'someone-else', description: '' },
            { id: SERVER_B, name: 'Server B', owner_id: 'someone-else', description: '' },
        ],
        channels: {},
        members: {},
        permissions: {},
        messages: {},
        unreadCounts: {},
    };
    window.AppState = globalThis.AppState;
    window.MessageState = { clearAllTypingState() {} };
}

const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function gatedApi() {
    let release;
    const gate = new Promise((r) => { release = r; });
    let calls = 0;
    globalThis.PlexiAPI.getMyPermissions = async () => ({});
    globalThis.PlexiAPI.setSetting = async () => ({});
    globalThis.PlexiAPI.acknowledgeMessages = async () => ({});
    globalThis.PlexiAPI.getServerChannels = async () => {
        calls += 1;
        await gate;
        return [{ id: 'ch-1', name: 'general', channel_type: 'text' }];
    };
    return { gate: () => release({}), calls: () => calls };
}

test('a second server click while the first switch is in flight is collapsed', async () => {
    mount();
    setupState();
    const api = gatedApi();

    const first = selectServer(SERVER_A);
    const second = selectServer(SERVER_A);
    await settle();
    assert.equal(api.calls(), 1, 'only one channel fetch for two rapid clicks');

    api.gate();
    await Promise.all([first, second]);
    assert.equal(api.calls(), 1, 'still one fetch once the switch settles');
});

test('the switching control exposes busy/disabled feedback and the stale message area shows a loader', async () => {
    mount();
    setupState();
    const api = gatedApi();

    const pending = selectServer(SERVER_A);
    await settle();

    const item = document.querySelector(`[data-server-id="${SERVER_A}"]`);
    assert.equal(item.getAttribute('aria-busy'), 'true', 'switching server is marked busy');
    assert.equal(item.getAttribute('aria-disabled'), 'true', 'switch control is exposed as disabled');

    const list = document.getElementById('messages-list');
    assert.equal(list.querySelectorAll('.pcx-loading-overlay').length, 1, 'a loader replaces the stale messages while switching');

    api.gate();
    await pending;

    assert.equal(item.getAttribute('aria-busy'), null, 'busy state is cleared after settling');
    assert.equal(item.getAttribute('aria-disabled'), null, 'switch control is re-enabled after settling');
    assert.equal(list.querySelectorAll('.pcx-loading-overlay').length, 0, 'loader is removed after settling');
});

test('an in-flight switch for one account does not block another account', async () => {
    mount();
    setupState('user-1');
    const api = gatedApi();

    const first = selectServer(SERVER_A);
    await settle();
    assert.equal(api.calls(), 1);

    // Same-tab account switch: a different account must be able to select a
    // server even though user-1's request is still pending.
    globalThis.AppState.currentUser = { id: 'user-2' };
    const second = selectServer(SERVER_B);
    await settle();
    assert.equal(api.calls(), 2, 'a different account is not blocked by the previous account in-flight state');

    api.gate();
    await Promise.all([first, second]);
});
