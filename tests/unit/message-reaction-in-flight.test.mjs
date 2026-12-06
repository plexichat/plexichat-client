// Regression: MessageState.toggleReaction is the PUT/DELETE behind a reaction
// chip click (window.toggleReaction). It had no in-flight guard, so a rapid
// double-click while the first request was still pending issued a second,
// opposite request -- the optimistic toggle flips `me` between the two clicks,
// so the pair races the server and leaves the chip out of sync. The guard must
// be keyed to the signed-in account so a same-tab account switch cannot inherit
// a pending guard. Scalar / boolean assertions against a promise gate only --
// no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

const CHANNEL = 'reaction-guard-channel';
const MESSAGE = 'm1';
const EMOJI = '\u{1F44D}';

let apiCalls = [];
let toasts = [];

win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;

const render = () => {};

function signInAs(userId) {
    const message = { id: MESSAGE, reactions: [] };
    const state = {
        currentUser: userId == null ? null : { id: userId },
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [message] },
    };
    globalThis.AppState = state;
    win.AppState = state;
    return message;
}

function setupReaction(result) {
    apiCalls = [];
    toasts = [];
    globalThis.PlexiAPI = {
        addReaction: () => { apiCalls.push('add'); return Promise.resolve(result); },
        removeReaction: () => { apiCalls.push('remove'); return Promise.resolve(result); },
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((r) => { setTimeout(r, 0); });
const pendingSize = () => MessageState._reacting?.size ?? 0;

test('rapid repeated toggleReaction calls issue a single request', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupReaction(gate.promise);

    const first = MessageState.toggleReaction(MESSAGE, EMOJI, render);
    const second = MessageState.toggleReaction(MESSAGE, EMOJI, render);
    const callsAfterDoubleClick = apiCalls.length;
    const guardedWhilePending = pendingSize();

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second click while one toggle is in flight must not issue another request');
    assert.equal(guardedWhilePending, 1, 'the in-flight guard tracks the pending toggle');
    assert.equal(pendingSize(), 0, 'the guard is released once the request settles');
});

test('a refused toggle releases the guard and surfaces an error', async () => {
    signInAs('user-stable');
    setupReaction({ error: { message: 'permission denied' } });
    await MessageState.toggleReaction(MESSAGE, EMOJI, render);
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');
    assert.equal(pendingSize(), 0, 'a refused toggle releases the guard');
});

test('a pending reaction guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupReaction(gate.promise);

    const pending = MessageState.toggleReaction(MESSAGE, EMOJI, render);
    assert.equal(apiCalls.length, 1);
    assert.equal(pendingSize(), 1, 'user a has a pending toggle');

    // Same-tab account switch: identical channel and message id, new account.
    signInAs('user-b');
    const other = MessageState.toggleReaction(MESSAGE, EMOJI, render);
    assert.equal(apiCalls.length, 2, 'the new account may toggle the same message id');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
    assert.equal(pendingSize(), 0, 'both guards released');
});
