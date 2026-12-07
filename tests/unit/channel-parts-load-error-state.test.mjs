/**
 * UX regression for the server-rail channel loader: the old failure path
 * replaced the skeleton with a bare `<div class="loading">Failed to load
 * channels</div>` and a toast, with no way to recover. Assertions stay scalar
 * and attribute-based on purpose.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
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

const SERVER = 'srv3';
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

function setApi(request) {
    globalThis.PlexiAPI = { getServerChannels: request };
    window.PlexiAPI = globalThis.PlexiAPI;
}

function reset() {
    list.innerHTML = '';
    list.removeAttribute('aria-busy');
    delete list._channelErrorRenderKey;
    globalThis.AppState.channels = {};
    globalThis.AppState.currentChannel = null;
}

test('a failed rail channel load shows a retryable alert instead of a loading div', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return { error: { message: 'offline' } }; });

    await loadChannels(SERVER, false);

    const text = String(list.textContent);
    assert.equal(calls, 1, 'the loader attempted the request');
    assert.equal(text.includes('Could not load channels'), true, `expected an error message, got ${JSON.stringify(text)}`);
    assert.equal(text.includes('No channels'), false, 'a failed fetch is not an empty server');
    assert.equal(list.querySelector('.loading') !== null, false, 'no misleading loading state after failure');
    assert.equal(list.querySelector('[role="alert"]') !== null, true, 'error is an alert region');
    const retry = list.querySelector('.channel-list-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading channels');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy cleared when the request settles');

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a successful load after failure replaces the alert with the channel rows', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) return { error: { message: 'offline' } };
        return [{ id: 'c1', name: 'general', channel_type: 'text' }];
    });

    await loadChannels(SERVER, false);
    assert.equal(
        String(list.textContent).includes('Could not load channels'), true,
        `expected an error message, got ${JSON.stringify(String(list.textContent))}`,
    );

    fail = false;
    globalThis.AppState.channels = {};
    await loadChannels(SERVER, false);

    assert.equal(String(list.textContent).includes('Could not load channels'), false);
    assert.equal(list.querySelector('.channel-list-retry'), null, 'no retry after a successful load');
    assert.equal(list.querySelectorAll('.channel-item').length >= 1, true, 'real rows are rendered');
    assert.equal(list.getAttribute('aria-busy'), 'false', 'busy cleared on success');
});
