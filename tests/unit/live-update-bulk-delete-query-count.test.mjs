import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// live-update.js is a classic global script: it reads `window`, `document`,
// `AppState` and `escapeCssSelector` at import time. Install fresh globals.
const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.escapeCssSelector = (v) => String(v).replace(/["\\]/g, '\\$&');

function freshState(channelId = 'chan-1') {
    return {
        currentUser: { id: 'u1' },
        currentServer: null,
        currentChannel: { id: channelId },
        servers: [],
        channels: {},
        roles: {},
        bans: {},
        invites: {},
        webhooks: {},
        threads: {},
        relationships: [],
    };
}

globalThis.AppState = freshState();
await import('../../src/js/live-update.js');
const LiveUpdate = window.LiveUpdate;

function seedMessages(ids) {
    document.body.innerHTML = ids
        .map((id) => `<div class="message" data-message-id="${id}">${id}</div>`)
        .join('');
}

/** Count targeted document.querySelector calls while `fn` runs. */
function countTargetedQueries(fn) {
    const real = document.querySelector.bind(document);
    let calls = 0;
    document.querySelector = (selector) => {
        calls += 1;
        return real(selector);
    };
    try {
        fn();
    } finally {
        document.querySelector = real;
    }
    return calls;
}

const N = 200;
const ids = Array.from({ length: N }, (_, i) => `m${i}`);

test('MESSAGE_DELETE_BULK removes many rows with a single DOM query', () => {
    globalThis.AppState = freshState('chan-1');
    seedMessages([...ids, 'keep']);

    const queries = countTargetedQueries(() => {
        LiveUpdate.handleGateway('MESSAGE_DELETE_BULK', {
            channel_id: 'chan-1',
            message_ids: ids,
        });
    });

    // Before the fix this was one full-document CSS-selector scan PER id.
    assert.ok(
        queries <= 1,
        `expected at most one targeted query for ${N} deletes, got ${queries}`,
    );

    const remaining = [...document.querySelectorAll('[data-message-id]')]
        .map((el) => el.getAttribute('data-message-id'));
    assert.deepEqual(remaining, ['keep'], 'only the non-target row should remain');
});

test('bulk-delete index is rebuilt per event, so a channel/account switch cannot remove stale rows', () => {
    globalThis.AppState = freshState('chan-A');
    seedMessages(['a1', 'a2', 'a3']);
    LiveUpdate.handleGateway('MESSAGE_DELETE_BULK', {
        channel_id: 'chan-A',
        message_ids: ['a1', 'a2'],
    });
    assert.deepEqual(
        [...document.querySelectorAll('[data-message-id]')].map((el) => el.dataset.messageId),
        ['a3'],
    );

    // Switch identity/channel and swap the DOM out from under the module.
    globalThis.AppState = freshState('chan-B');
    seedMessages(['b1', 'b2', 'b3']);
    LiveUpdate.handleGateway('MESSAGE_DELETE_BULK', {
        channel_id: 'chan-B',
        message_ids: ['b2'],
    });
    assert.deepEqual(
        [...document.querySelectorAll('[data-message-id]')].map((el) => el.dataset.messageId),
        ['b1', 'b3'],
        'only the current channel row is removed; no stale index leaks across the switch',
    );
});

test('bulk delete for a non-active channel leaves the DOM untouched', () => {
    globalThis.AppState = freshState('chan-1');
    seedMessages(['m1', 'm2']);
    const queries = countTargetedQueries(() => {
        LiveUpdate.handleGateway('MESSAGE_DELETE_BULK', {
            channel_id: 'some-other-channel',
            message_ids: ['m1'],
        });
    });
    assert.equal(queries, 0, 'no DOM queries when the event targets another channel');
    assert.equal(document.querySelectorAll('[data-message-id]').length, 2);
});
