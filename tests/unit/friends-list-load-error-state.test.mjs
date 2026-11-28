/**
 * UX regression: a failed relationships fetch with no cached roster must not be
 * presented as the "No pending friend requests" / "No blocked users" empty
 * states. The sidebar now paints a retryable alert instead. All assertions are
 * scalar/attribute (text, counts, attributes) -- no happy-dom DOM deep-diff.
 */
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
// so the render path stays exercised in this harness.
globalThis.requestAnimationFrame = (cb) => { cb(); return null; };

let toasts = 0;
window.escapeHtml = (s) => String(s);
window.openModal = () => {};
window.showToast = () => { toasts += 1; };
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

const friends = await import('../../src/js/friends/index.js');

const flush = () => new Promise((resolve) => { setImmediate(resolve); });
const offline = async () => ({ error: { message: 'offline' } });

function list() {
    let el = document.getElementById('channel-list');
    if (!el) {
        document.body.innerHTML = '<div id="channel-list"></div>';
        el = document.getElementById('channel-list');
    }
    return el;
}

function reset() {
    document.body.innerHTML = '';
    list();
    AppState.relationships = [];
    AppState.dmChannels = [];
    AppState.currentUser = { id: 'me', username: 'Me' };
    AppState.currentChannel = { channel_type: 'text' };
    toasts = 0;
}

function setApi(getRelationships) {
    globalThis.PlexiAPI = { getRelationships };
    window.PlexiAPI = globalThis.PlexiAPI;
}

test('a failed relationships fetch renders a retryable alert, not empty states', async () => {
    reset();
    let calls = 0;
    setApi(async () => { calls += 1; return offline(); });

    await friends.loadRelationships();

    const el = list();
    const text = String(el.textContent);
    assert.equal(calls, 1, 'the loader attempted the request');
    assert.equal(text.includes('Could not load friends'), true,
        `expected an error message, got ${JSON.stringify(text)}`);
    assert.equal(text.includes('No pending friend requests'), false,
        'a failed fetch must never be shown as an empty request list');
    assert.equal(text.includes('No blocked users'), false,
        'a failed fetch must never be shown as an empty block list');
    const alert = el.querySelector('[role="alert"]');
    assert.ok(alert, 'the error is an alert region');
    assert.equal(alert.classList.contains('friend-list-error'), true);
    const retry = el.querySelector('.friend-list-retry');
    assert.ok(retry, 'retry action is present');
    assert.equal(retry.getAttribute('aria-label'), 'Retry loading friends');
    assert.equal(retry.getAttribute('type'), 'button');
    assert.equal(toasts >= 1, true, 'the failure is still announced by a toast');

    retry.click();
    await flush();
    await flush();
    assert.equal(calls, 2, 'retry re-issues the request');
    assert.equal(String(list().textContent).includes('Could not load friends'), true,
        'a second failure keeps the error panel');
});

test('a later successful load replaces the error with the honest empty states', async () => {
    reset();
    setApi(offline);
    await friends.loadRelationships();
    assert.equal(String(list().textContent).includes('Could not load friends'), true,
        'baseline failure presents the error panel');

    setApi(async () => []);
    await friends.loadRelationships();

    const el = list();
    const text = String(el.textContent);
    assert.equal(text.includes('Could not load friends'), false,
        'the error panel is gone after a successful load');
    assert.equal(text.includes('No pending friend requests'), true,
        'a genuine empty roster shows the real requests empty state');
    assert.equal(text.includes('No blocked users'), true,
        'a genuine empty roster shows the real blocked empty state');
    assert.equal(el.querySelector('.friend-list-retry'), null,
        'no retry action once data loaded honestly');
    assert.equal(el.querySelector('[role="alert"]'), null,
        'no alert region once data loaded honestly');
});
