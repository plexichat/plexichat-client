// Regression guard for state lookup cost: resolving users/channels/messages
// by id must stay O(1) via the Map index rather than degrading into a linear
// Array.find scan over the whole collection as collections grow.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const window = new Window();
globalThis.window = window;
globalThis.document = window.document;
globalThis.localStorage = window.localStorage;

await import('../../src/js/state.js');
const { AppState } = window;
const StateIndex = window.StateIndex;

test('indexed lookups stay far cheaper than linear scans at scale', (t) => {
    const n = 4000;
    const lookups = 1000;
    AppState.messages = {
        c1: Array.from({ length: n }, (_, i) => ({ id: 'm' + i, content: 'x' })),
    };
    AppState.channels = {
        s1: Array.from({ length: n }, (_, i) => ({ id: 'c' + i, name: 'ch' })),
    };
    AppState.members = {
        s1: Array.from({ length: n }, (_, i) => ({ user_id: 'u' + i, username: 'user' })),
    };
    StateIndex.rebuildStateIndexes();

    const msgId = 'm' + (n - 1);
    const chId = 'c' + (n - 1);
    const userId = 'u' + (n - 1);
    let h = process.hrtime.bigint();
    for (let i = 0; i < lookups; i++) {
        StateIndex.getMessageById(msgId);
        StateIndex.getChannelById(chId);
        StateIndex.getUserById(userId);
    }
    const indexedMs = Number(process.hrtime.bigint() - h) / 1e6;

    h = process.hrtime.bigint();
    for (let i = 0; i < lookups; i++) {
        AppState.messages.c1.find((m) => m.id === msgId);
        AppState.channels.s1.find((c) => c.id === chId);
        AppState.members.s1.find((m) => m.user_id === userId);
    }
    const linearMs = Number(process.hrtime.bigint() - h) / 1e6;

    t.diagnostic(`indexed ${indexedMs.toFixed(1)}ms vs linear ${linearMs.toFixed(1)}ms ` +
        `over ${n} users/channels/messages`);
    assert.ok(indexedMs < linearMs / 5,
        `indexed (${indexedMs.toFixed(1)}ms) should beat linear scan (${linearMs.toFixed(1)}ms)`);
});

test('index footprint tracks collections without duplicate entries', () => {
    const stats = StateIndex.getStateIndexStats();
    assert.equal(stats.messages, 4000);
    assert.equal(stats.channels, 4000);
    assert.equal(stats.users, 4000);
});
