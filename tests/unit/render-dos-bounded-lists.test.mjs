// Perf + security regression (render DoS): two server-controlled lists that
// used to build one DOM node (and, for bookmarks, two listeners) per entry on
// every render are now mounted through window.BoundedList. Opening the device
// settings or a bookmark-heavy channel with a hostile/oversized API response
// must not create an unbounded number of nodes or do unbounded per-item work.
//
// The assertions measure mounted node counts and the window helper's cap, and
// verify that the XSS guards (the statically imported escapers) were NOT
// weakened: hostile values still survive only as escaped text/attributes.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;
Object.defineProperty(globalThis, 'navigator', {
    value: window.navigator,
    configurable: true,
});

const toasts = [];
window.showToast = (msg) => toasts.push(String(msg));
globalThis.showToast = window.showToast;

const XSS_HTML = '<img src=x onerror="window.__pwned=1">';
const XSS_ATTR = 'a" data-pwned="1';

// ---------------------------------------------------------------------------
// Bookmarks panel
// ---------------------------------------------------------------------------

const scrolled = [];
window.scrollToMessage = (id) => scrolled.push(String(id));

globalThis.AppState = { currentChannel: { id: 'chan-1' } };
let bookmarkRows = [];
globalThis.PlexiAPI = {
    listBookmarks: async () => ({ bookmarks: bookmarkRows }),
    removeBookmark: async () => ({}),
};

const { showBookmarksModal } = await import('../../src/js/features/bookmarks.js');
const BoundedList = window.BoundedList;
assert.ok(BoundedList, 'bounded-list helper is installed');

function makeBookmarks(count, hostile = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: hostile && i === 0 ? XSS_ATTR : `bm-${i}`,
        message_id: `msg-${i}`,
        conversation_id: 'chan-1',
        label: hostile && i === 0 ? XSS_HTML : `Bookmark ${i}`,
        message_content: hostile && i === 0 ? XSS_HTML : `Body ${i}`,
        created_at: 1718452800000,
    }));
}

async function openBookmarks(rows) {
    bookmarkRows = rows;
    document.body.innerHTML = '';
    await showBookmarksModal();
    return document.getElementById('bookmarks-list');
}

test('bookmarks: a large server-controlled list mounts only a bounded window', async () => {
    const list = await openBookmarks(makeBookmarks(1500));

    const rows = list.querySelectorAll('.feature-list-item[data-bookmark-id]');
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);
    assert.ok(list.querySelector('.bounded-list-spacer-top'));
    assert.ok(list.querySelector('.bounded-list-spacer-bottom'));

    // Only the head of the list is mounted, in order.
    assert.equal(rows[0].dataset.bookmarkMsgId, 'msg-0');
});

test('bookmarks: the window is real (scroll swaps a bounded slice)', async () => {
    const list = await openBookmarks(makeBookmarks(1500));
    const first = list.querySelector('.feature-list-item').dataset.bookmarkMsgId;

    // Give the scroll container a viewport, then scroll far into the list.
    Object.defineProperty(list, 'clientHeight', { value: 600, configurable: true });
    list.scrollTop = 12000;
    list.dispatchEvent(new window.Event('scroll'));
    await Promise.resolve();

    const rows = [...list.querySelectorAll('.feature-list-item[data-bookmark-id]')];
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(rows[0].dataset.bookmarkMsgId, first, 'a different slice mounted');
    const ids = rows.map((r) => r.dataset.bookmarkMsgId);
    assert.equal(new Set(ids).size, ids.length, 'no row mounted twice');
});

test('bookmarks: XSS guards are intact for hostile labels/ids', async () => {
    const list = await openBookmarks(makeBookmarks(600, true));

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(list.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(list.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.equal(list.querySelectorAll('[data-pwned]').length, 0, 'id cannot break out of attribute');
    assert.ok(list.textContent.includes(XSS_HTML), 'payload survives only as text');
});

test('bookmarks: small list renders fully and delegated actions still work', async () => {
    const list = await openBookmarks(makeBookmarks(3));
    assert.equal(list.querySelectorAll('.feature-list-item[data-bookmark-id]').length, 3);

    // Row click (jump) still works through the delegated container handler.
    scrolled.length = 0;
    list.querySelector('.feature-list-item').click();
    await new Promise((r) => { setTimeout(r, 10); });
    assert.deepEqual(scrolled, ['msg-0']);

    // Remove still works and keeps the windowed model consistent.
    list.querySelector('.feature-item-remove').click();
    await new Promise((r) => { setTimeout(r, 10); });
    assert.equal(list.querySelectorAll('.feature-list-item[data-bookmark-id]').length, 2,
        'the removed bookmark is gone from the trimmed model');
});

// ---------------------------------------------------------------------------
// Devices settings list
// ---------------------------------------------------------------------------

const { PlexiAPI } = await import('../../src/js/api.js');
const { loadDevices } = await import('../../src/js/settings/sessions/devices.js');

function makeDevices(count, hostile = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: hostile && i === 0 ? XSS_ATTR : `dev-${i}`,
        name: hostile && i === 0 ? XSS_HTML : `Device ${i}`,
        device_type: 'desktop',
        trusted: i % 2 === 0,
        first_seen_at: 1718452800000,
        last_seen_at: 1718452800000,
    }));
}

async function openDevices(devices) {
    PlexiAPI.getDevices = async () => devices;
    document.body.innerHTML = '<div id="devices-list" class="sessions-list"></div>';
    const container = document.getElementById('devices-list');
    await loadDevices();
    return container;
}

test('devices: a large server-controlled list mounts only a bounded window', async () => {
    const container = await openDevices(makeDevices(1000));
    const rows = container.querySelectorAll('.device-item');
    assert.ok(rows.length > 0, 'some rows mount');
    assert.ok(rows.length <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${rows.length}`);
    assert.ok(container.querySelector('.bounded-list-spacer-top'));
    assert.ok(container.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(rows[0].dataset.deviceId, 'dev-0');
});

test('devices: XSS guards are intact for hostile names/ids', async () => {
    const container = await openDevices(makeDevices(500, true));
    assert.equal(container.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(container.querySelectorAll('[onerror]').length, 0, 'no injected handler');
    assert.equal(container.querySelectorAll('[data-pwned]').length, 0, 'id cannot break out of attribute');
    assert.ok(container.textContent.includes(XSS_HTML), 'payload survives only as text');
});

test('devices: small list renders fully with all controls', async () => {
    const container = await openDevices(makeDevices(3));
    assert.equal(container.querySelectorAll('.device-item').length, 3);
    assert.equal(container.querySelectorAll('.rename-device-btn').length, 3);
    assert.equal(container.querySelectorAll('.revoke-device-btn').length, 3);
});

test('devices: empty and error responses drop window state', async () => {
    let container = await openDevices([]);
    assert.match(container.textContent, /No devices recorded yet/);
    assert.equal(container.__boundedList, undefined, 'no stale window state');

    PlexiAPI.getDevices = async () => ({ error: { message: 'nope' } });
    document.body.innerHTML = '<div id="devices-list" class="sessions-list"></div>';
    container = document.getElementById('devices-list');
    await loadDevices();
    assert.match(container.textContent, /Unable to load devices/);
    assert.equal(container.__boundedList, undefined, 'no stale window state');
});
