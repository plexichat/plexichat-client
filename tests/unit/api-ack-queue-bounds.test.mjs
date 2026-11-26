// Regression: the batched ACK queues reset a 500ms debounce on every call.
// A caller that acknowledges faster than that window could postpone the flush
// forever, pinning every waiter's promise and growing the queue/waiter arrays
// without bound. They must now flush on a max-wait deadline and at a hard
// batch cap, and must reject prototype-pollution channel ids.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window({ url: 'https://app.example/' });
globalThis.window = window;
globalThis.localStorage = window.localStorage;
globalThis.sessionStorage = window.sessionStorage;

let fetchCalls = [];
globalThis.fetch = async (url, options) => {
    fetchCalls.push({ url, options });
    return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => ({ success: true }),
    };
};

const { state } = await import('../../src/js/api/state.js');
const messages = await import('../../src/js/api/messages.js');
const channels = await import('../../src/js/api/channels.js');
const channelMgmt = await import('../../src/js/api/channel-mgmt.js');

state.baseUrl = 'https://app.example/api/v1';

function reset() {
    fetchCalls = [];
    // Session teardown clears every ACK queue and its pending flush timer.
    for (const mod of [messages, channels, channelMgmt]) {
        try { mod.clearAcknowledgementQueue?.(); } catch { /* channels.js keeps it private */ }
    }
}

function bulkCalls() {
    return fetchCalls.filter(({ url }) => String(url).includes('/channels/ack/bulk'));
}

test('a burst larger than the batch cap flushes immediately instead of pinning waiters', async () => {
    reset();
    const promises = [];
    // Well past any reasonable debounce window, all issued synchronously.
    for (let i = 0; i < 300; i += 1) {
        promises.push(messages.acknowledgeMessages(`channel-${i}`, i).catch(() => {}));
    }
    // No timers have run yet: the hard cap alone must have forced a flush.
    assert.ok(bulkCalls().length >= 1, 'burst triggered an immediate bulk ACK');
    // The forced flush drains one bounded batch; the remainder stays below
    // the cap and is flushed by the normal debounce.
    assert.ok(
        Object.keys(messages._ackQueue).length < 256,
        'queue never grows past the hard batch cap',
    );
    await Promise.all(promises);
    reset();
});

test('continuous acks cannot starve the max-wait flush deadline', async () => {
    reset();
    const promises = [];
    let interval = null;
    const stop = () => { if (interval) clearInterval(interval); interval = null; };
    interval = setInterval(() => {
        promises.push(messages.acknowledgeMessages(`stream-channel`, Date.now()).catch(() => {}));
        if (bulkCalls().length > 0) stop();
    }, 40);

    const deadline = Date.now() + 4000;
    while (bulkCalls().length === 0 && Date.now() < deadline) {
        await new Promise((resolve) => { setTimeout(resolve, 50); });
    }
    stop();
    assert.ok(
        bulkCalls().length >= 1,
        'a steady ack stream still flushes within the bounded max-wait window',
    );
    await Promise.all(promises);
    reset();
});

test('prototype-pollution channel ids are rejected and cannot reparent the queue', async () => {
    reset();
    for (const mod of [messages, channelMgmt]) {
        for (const key of ['__proto__', 'constructor', 'prototype']) {
            await assert.rejects(
                () => mod.acknowledgeMessages(key, { role: 'admin' }),
                /Unsafe channel id/,
                `${key} rejected by ${mod === messages ? 'messages' : 'channel-mgmt'}`,
            );
        }
    }
    assert.equal(Object.getPrototypeOf(messages._ackQueue), null, 'queue keeps a null prototype');
    assert.equal(Object.getPrototypeOf(channelMgmt._ackQueue), null, 'queue keeps a null prototype');
    assert.equal({}.role, undefined, 'Object.prototype was not polluted');
    assert.equal(bulkCalls().length, 0, 'no request was sent for an unsafe id');
    reset();
});

test('the effective channels.acknowledgeMessages is bounded too', async () => {
    reset();
    const promises = [];
    for (let i = 0; i < 300; i += 1) {
        promises.push(channels.acknowledgeMessages(`c-${i}`, i).catch(() => {}));
    }
    assert.ok(bulkCalls().length >= 1, 'channels batch cap flushes immediately');
    await Promise.all(promises);
    reset();
});
