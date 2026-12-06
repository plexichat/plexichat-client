/**
 * UX regression: a failed channel-list fetch must not be presented as an
 * empty server or as a recovery-less toast. The error state must say the
 * load failed, expose a retry action, and clear aria-busy when it settles.
 *
 * Assertions stay scalar/attribute (text, counts, attributes): happy-dom DOM
 * deep-diff of whole trees OOMs in this workspace.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

const SERVER = 'srv1';
globalThis.AppState = {
    channels: {},
    unreadCounts: {},
    currentServer: { id: SERVER, owner_id: 'someone-else' },
    currentUser: { id: 'user-1' },
    currentChannel: null,
};
window.AppState = globalThis.AppState;

let toasts = 0;
window.showToast = () => { toasts += 1; };
window.hasPermission = () => false;
window.selectChannel = async () => {};
globalThis.getCachedChannels = async () => [];
globalThis.cacheChannels = async () => {};

const { loadChannels } = await import('../../src/js/modules/servers/channels.js');

function list() {
    let el = document.getElementById('channel-list');
    if (!el) {
        el = document.createElement('div');
        el.id = 'channel-list';
        document.body.appendChild(el);
    }
    return el;
}

function reset() {
    const el = list();
    el.innerHTML = '';
    el.removeAttribute('aria-busy');
    delete el._channelErrorRenderKey;
    globalThis.AppState.channels = {};
    globalThis.AppState.currentChannel = null;
    toasts = 0;
}

function setApi(request) {
    globalThis.PlexiAPI = { getServerChannels: request };
    window.PlexiAPI = globalThis.PlexiAPI;
}

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

test('a failed channel fetch renders a retryable alert, not an empty server', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return { error: { message: 'offline' } }; });

    await loadChannels(SERVER, false);

    const el = list();
    assert.equal(calls, 1, 'the loader actually attempted the request');
    assert.equal(
        String(el.textContent).includes('Could not load channels'), true,
        `expected an error message, got ${JSON.stringify(String(el.textContent))}`,
    );
    assert.equal(
        String(el.textContent).includes('No channels'), false,
        'a failed fetch must never be presented as an empty server',
    );
    assert.equal(el.querySelector('[role="alert"]') !== null, true, 'error is an alert region');
    assert.equal(el.querySelector('.loading') !== null, false, 'no misleading loading state after failure');
    const retry = el.querySelector('.channel-list-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading channels');
    assert.equal(el.getAttribute('aria-busy'), null, 'busy cleared when the request settles');
    assert.equal(toasts >= 1, true, 'the failure is still announced by a toast');

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
});

test('a later successful load replaces the error with the honest empty state', async () => {
    reset();
    let fail = true;
    setApi(async () => {
        if (fail) return { error: { message: 'offline' } };
        return [];
    });

    await loadChannels(SERVER, false);
    assert.equal(String(list().textContent).includes('Could not load channels'), true);

    fail = false;
    await loadChannels(SERVER, false);

    const el = list();
    assert.equal(
        String(el.textContent).includes('No channels'), true,
        'a successful empty response shows the real empty state',
    );
    assert.equal(String(el.textContent).includes('Could not load channels'), false);
    assert.equal(el.querySelector('.channel-list-retry'), null, 'no retry on an honest empty state');
});
