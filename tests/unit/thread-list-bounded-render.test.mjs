// Perf + security regression (render DoS): the thread list used to mount one
// DOM row (and two listeners) per thread on every render. A channel with a
// hostile/oversized `listChannelThreads` response could therefore create an
// unbounded number of nodes. The list is now mounted through window.BoundedList.
//
// The assertions measure mounted node counts, verify the window is a real
// keyed/reconciled slice (not just a static cap), and confirm the XSS guards
// (the statically imported escapers) were NOT weakened: hostile values still
// survive only as escaped text/attributes.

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
globalThis.requestAnimationFrame = (cb) => cb();
globalThis.showToast = () => {};
window.showToast = globalThis.showToast;

const XSS_HTML = '<img src=x onerror="window.__pwned=1">';
const XSS_ATTR = 'a" data-pwned="1';
const XSS_STATE = '<svg onload="window.__pwned=1">';

// openThread() is reached through the delegated container handler. Stub the
// API it uses and record which id it was asked to open.
const openedIds = [];
globalThis.AppState = { currentChannel: { id: 'chan-1' }, threads: {} };
globalThis.PlexiAPI = {
    getThread: async (id) => { openedIds.push(String(id)); return { name: 'Thread' }; },
    getThreadMessages: async () => ({ messages: [] }),
};
window.PlexiAPI = globalThis.PlexiAPI;

const appContainer = document.createElement('div');
appContainer.className = 'app-container';
document.body.appendChild(appContainer);

const { renderThreadsList } = await import('../../src/js/features/thread.js');
const { escapeAttribute, escapeHtml } = await import('../../src/js/ui/sanitize.js');
const BoundedList = window.BoundedList;
assert.ok(BoundedList, 'bounded-list helper is installed');

function makeThreads(count, hostile = false) {
    return Array.from({ length: count }, (_, i) => ({
        id: hostile && i === 0 ? XSS_ATTR : `thread-${i}`,
        name: hostile && i === 0 ? XSS_HTML : `Thread ${i}`,
        state: hostile && i === 0 ? XSS_STATE : 'active',
        message_count: i,
        created_at: 1718452800000,
    }));
}

function mountList(threads, { clientHeight = 600 } = {}) {
    document.body.querySelector('#threads-list')?.remove();
    const el = document.createElement('div');
    el.id = 'threads-list';
    document.body.appendChild(el);
    if (clientHeight != null) {
        Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true });
    }
    renderThreadsList(threads);
    return el;
}

const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });

test('thread list: a large server-controlled list mounts only a bounded window', () => {
    const threads = makeThreads(2000);

    // "Before": the pre-hardening renderer mounted one .thread-row per item.
    const reference = document.createElement('div');
    reference.innerHTML = threads.map((t) => `<div class="thread-row" data-thread-id="${escapeAttribute(String(t.id))}"><span class="thread-name">${escapeHtml(t.name || 'Untitled')}</span></div>`).join('');
    const before = reference.querySelectorAll('.thread-row').length;
    assert.equal(before, threads.length, 'the old renderer was uncapped');
    assert.ok(before > BoundedList.MAX_MOUNTED_ROWS, 'baseline exceeds the cap');

    const el = mountList(threads);
    const after = el.querySelectorAll('.thread-row').length;
    assert.ok(after > 0, 'some rows mount');
    assert.ok(after <= BoundedList.MAX_MOUNTED_ROWS,
        `mounted rows are capped, got ${after}`);
    assert.ok(after < before, 'far fewer nodes than the old full render');
    assert.ok(el.querySelector('.bounded-list-spacer-top'));
    assert.ok(el.querySelector('.bounded-list-spacer-bottom'));
    assert.equal(el.querySelector('.thread-row').dataset.threadId, 'thread-0');
});

test('thread list: scrolling swaps a bounded slice with keyed reconciliation', async () => {
    const el = mountList(makeThreads(2000));
    const firstId = el.querySelector('.thread-row').dataset.threadId;

    // A key that stays inside both windows must keep its exact node/listeners.
    // (The helper keeps a 20-row buffer, so index 0 survives a 10-row scroll;
    // move 30 rows so the head changes but index 20 stays in both windows.)
    const survivorKey = 'thread:20:thread-20';
    const findByKey = () => [...el.querySelectorAll('.thread-row')]
        .find((row) => row.dataset.boundedKey === survivorKey);
    const survivorBefore = findByKey();
    assert.ok(survivorBefore, 'survivor key is mounted in the first window');

    el.scrollTop = 1320;
    el.dispatchEvent(new window.Event('scroll'));
    await tick();

    const rows = [...el.querySelectorAll('.thread-row')];
    assert.ok(rows.length > 0 && rows.length <= BoundedList.MAX_MOUNTED_ROWS);
    assert.notEqual(rows[0].dataset.threadId, firstId, 'a different slice mounted');
    const ids = rows.map((r) => r.dataset.threadId);
    assert.equal(new Set(ids).size, ids.length, 'no row mounted twice');
    const keys = rows.map((r) => r.dataset.boundedKey);
    assert.equal(new Set(keys).size, keys.length, 'no key mounted twice');
    assert.ok(findByKey() === survivorBefore, 'surviving key kept its exact node');
});

test('thread list: XSS guards are intact for hostile names/ids/states', () => {
    const el = mountList(makeThreads(600, true));

    assert.equal(window.__pwned, undefined, 'no injected handler ran');
    assert.equal(el.querySelectorAll('img').length, 0, 'no injected <img>');
    assert.equal(el.querySelectorAll('svg').length, 0, 'no injected <svg>');
    assert.equal(el.querySelectorAll('[onerror], [onload]').length, 0, 'no injected handler');
    assert.equal(el.querySelectorAll('[data-pwned]').length, 0, 'id cannot break out of attribute');
    assert.ok(el.textContent.includes(XSS_HTML), 'name survives only as text');
    assert.ok(el.textContent.includes(XSS_STATE), 'state survives only as text');
    assert.equal(el.querySelector('.thread-row').getAttribute('data-thread-id'), XSS_ATTR);
});

test('thread list: small list renders fully and delegated actions still work', async () => {
    const el = mountList(makeThreads(3));
    assert.equal(el.querySelectorAll('.thread-row').length, 3);

    openedIds.length = 0;
    el.querySelector('.thread-row').click();
    await tick();
    assert.deepEqual(openedIds, ['thread-0'], 'row click opens the thread');

    const second = [...el.querySelectorAll('.thread-row')][1];
    second.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await tick();
    assert.deepEqual(openedIds, ['thread-0', 'thread-1'], 'keyboard activation opens the thread');
});

test('thread list: empty input drops bounded window state', () => {
    const el = mountList(makeThreads(5));
    assert.ok(el.__boundedList, 'window state was set');

    renderThreadsList([]);
    assert.match(el.textContent, /No threads yet/);
    assert.equal(el.__boundedList, undefined, 'no stale window state');
});
