// Channel topic history dialog.
//
// Covers the contracts the UI owns: newest-first entries with author and
// relative time, an honest empty and error state, copy to clipboard, and
// restore-to-composer that never applies the topic to the channel. Scalar
// assertions only -- no DOM deep-diffs.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.Event = window.Event;

const toasts = [];
window.showToast = (message, type) => { toasts.push({ message, type }); };

const MODULE_URL = '../../src/js/features/channel-topic-history.js';
let instance = 0;

/** Import a fresh module instance so per-module state never leaks between tests. */
async function freshModule() {
    instance += 1;
    return import(`${MODULE_URL}?test=${instance}`);
}

function resetDom() {
    document.body.innerHTML = '';
    toasts.length = 0;
    delete globalThis.PlexiAPI;
}

function stubApi(entries = [], error = null) {
    const calls = [];
    globalThis.PlexiAPI = {
        getChannelTopicHistory: async (channelId, limit) => {
            calls.push({ channelId: String(channelId), limit });
            return error ? { error } : entries;
        },
        // The dialog must never write to the channel; a spy documents that.
        updateChannel: async () => {
            throw new Error('topic history must not update the channel');
        },
    };
    return calls;
}

function entry(id, topic, username, changedAt) {
    return {
        id: String(id),
        channel_id: '9',
        topic,
        changed_by: String(id),
        user: { username },
        changed_at: changedAt,
    };
}

function tick() {
    return new Promise((resolve) => { setTimeout(resolve, 0); });
}

test('formatRelativeTime is scalar and tolerant of bad input', async () => {
    const mod = await freshModule();
    const now = Date.UTC(2026, 0, 1, 12, 0, 0);
    assert.equal(mod.formatRelativeTime(now - 30_000, now), 'just now');
    assert.equal(mod.formatRelativeTime(now - 60_000, now), '1 minute ago');
    assert.equal(mod.formatRelativeTime(now - 2 * 3_600_000, now), '2 hours ago');
    assert.equal(mod.formatRelativeTime(now - 3 * 86_400_000, now), '3 days ago');
    assert.equal(mod.formatRelativeTime(0, now), '');
    assert.equal(mod.formatRelativeTime('not-a-number', now), '');
    // Clock skew into the future reads as "just now", never negative.
    assert.equal(mod.formatRelativeTime(now + 5_000, now), 'just now');
});

test('opens with newest-first entries, author and relative time', async () => {
    resetDom();
    const mod = await freshModule();
    const now = Date.now();
    const calls = stubApi([
        entry(2, 'newer topic', 'alice', now - 60_000),
        entry(1, 'older topic', 'bob', now - 86_400_000),
    ]);

    await mod.openChannelTopicHistory({ id: '9', name: 'general' });

    assert.deepEqual(calls, [{ channelId: '9', limit: 20 }]);
    const rows = document.querySelectorAll('#channel-topic-history-list .feature-list-item');
    assert.equal(rows.length, 2);
    assert.equal(rows[0].dataset.entryId, '2');
    assert.equal(rows[0].querySelector('.feature-item-title').textContent, 'newer topic');
    assert.match(rows[0].querySelector('.feature-item-meta').textContent, /@alice/);
    assert.match(rows[0].querySelector('.feature-item-meta').textContent, /minute/);
    assert.equal(rows[1].querySelector('.feature-item-title').textContent, 'older topic');
    const modal = document.getElementById('channel-topic-history-modal');
    assert.equal(modal.classList.contains('hidden'), false);
    assert.equal(
        document.getElementById('channel-topic-history-subtitle').textContent,
        '#general',
    );
});

test('an empty history renders the empty state', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi([]);

    await mod.openChannelTopicHistory({ id: '9', name: 'general' });

    const empty = document.querySelector('#channel-topic-history-list .feature-empty');
    assert.ok(empty);
    assert.match(empty.textContent, /No topic changes recorded yet/);
});

test('a 404 renders an honest unavailable state', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi([], { code: 404, message: 'Channel not found' });

    await mod.openChannelTopicHistory({ id: '9' });

    const empty = document.querySelector('#channel-topic-history-list .feature-empty');
    assert.ok(empty);
    assert.match(empty.textContent, /no longer available/);
});

test('a cleared topic entry is labelled instead of rendered blank', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi([entry(1, '', 'alice', Date.now() - 1_000)]);

    await mod.openChannelTopicHistory({ id: '9' });

    const title = document.querySelector('.feature-item-title');
    assert.equal(title.textContent, 'Topic cleared');
    assert.equal(title.classList.contains('channel-topic-history-cleared'), true);
});

test('copy writes the entry topic to the clipboard', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi([entry(2, 'copy me', 'alice', Date.now() - 60_000)]);
    const copied = [];
    Object.defineProperty(globalThis, 'navigator', {
        value: { clipboard: { writeText: async (value) => { copied.push(value); } } },
        configurable: true,
    });

    await mod.openChannelTopicHistory({ id: '9' });
    document.querySelector('[data-action="copy"]').click();
    await tick();

    assert.deepEqual(copied, ['copy me']);
});

test('restore fills the composer but never applies the topic', async () => {
    resetDom();
    const mod = await freshModule();
    stubApi([entry(2, 'restore me', 'alice', Date.now() - 60_000)]);
    document.body.insertAdjacentHTML('beforeend', '<textarea id="message-input"></textarea>');

    await mod.openChannelTopicHistory({ id: '9' });
    document.querySelector('[data-action="restore"]').click();
    await tick();

    const input = document.getElementById('message-input');
    assert.equal(input.value, 'restore me');
    // Restoring closes the dialog and reports success; it must not touch the
    // channel (the stub's updateChannel throws if it is ever called).
    assert.equal(
        document.getElementById('channel-topic-history-modal').classList.contains('hidden'),
        true,
    );
    assert.equal(toasts.some((t) => t.type === 'success' && /restored/.test(t.message)), true);
});

test('a channel without an id never queries the API', async () => {
    resetDom();
    const mod = await freshModule();
    const calls = stubApi([]);

    await mod.openChannelTopicHistory({ name: 'general' });

    assert.deepEqual(calls, []);
});

test('a rejected fetch clears the loading state instead of staying busy', async () => {
    resetDom();
    const mod = await freshModule();
    // request() rejects on a transport failure (it only resolves {error} for
    // an HTTP response). The dialog used to await that rejection unguarded, so
    // it stayed on "Loading topic history…" with aria-busy="true" forever.
    globalThis.PlexiAPI = {
        getChannelTopicHistory: async () => {
            throw new Error('network down');
        },
    };

    await mod.openChannelTopicHistory({ id: '9', name: 'general' });

    const list = document.getElementById('channel-topic-history-list');
    assert.equal(list.getAttribute('aria-busy'), 'false');
    const error = list.querySelector('.feature-empty');
    assert.ok(error);
    assert.match(error.textContent, /Failed to load topic history/);
});
