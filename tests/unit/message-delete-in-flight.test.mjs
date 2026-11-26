// Regression: MessageState.deleteMessage is the async DELETE behind the
// message Delete button (window.deleteMessage). It had no in-flight guard, so
// a double-click / impatient repeat while the first DELETE was still pending
// issued the same DELETE twice. The guard must be keyed to the signed-in
// account so a same-tab account switch cannot inherit a pending guard.
// Scalar / boolean assertions against a controlled promise gate only -- no
// happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

const CHANNEL = 'delete-guard-channel';
const MESSAGE = 'm1';

let deleted = [];
let deletesRendered = 0;
let toasts = [];

win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;
globalThis.confirm = () => true;
MessageState.handleMessageDelete = () => { deletesRendered += 1; };

function signInAs(userId) {
    const state = {
        currentUser: userId == null ? null : { id: userId },
        currentChannel: { id: CHANNEL },
        messages: {},
    };
    globalThis.AppState = state;
    win.AppState = state;
    return state;
}

function setupDelete(result) {
    deleted = [];
    deletesRendered = 0;
    toasts = [];
    globalThis.PlexiAPI = {
        deleteMessage: (channelId, messageId) => {
            deleted.push(String(messageId));
            return Promise.resolve(result);
        },
    };
}

function deferred() {
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    return { promise, resolve };
}

const settle = () => new Promise((r) => setImmediate(r));
const pendingSize = () => MessageState._deleting?.size ?? 0;

test('rapid repeated deleteMessage calls issue a single DELETE', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupDelete(gate.promise);

    const first = MessageState.deleteMessage(MESSAGE, {});
    const second = MessageState.deleteMessage(MESSAGE, {});
    const callsAfterDoubleClick = deleted.length;
    const guardedWhilePending = pendingSize();

    gate.resolve({});
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsAfterDoubleClick, 1, 'a second call while one DELETE is in flight must not delete again');
    assert.equal(guardedWhilePending, 1, 'the in-flight guard tracks the pending DELETE');
    assert.equal(pendingSize(), 0, 'the guard is released once the request settles');
});

test('success renders the local delete and a failure surfaces an error', async () => {
    signInAs('user-stable');
    setupDelete({});
    await MessageState.deleteMessage(MESSAGE, {});
    await settle();
    assert.equal(deletesRendered, 1, 'success removes the message locally');
    assert.equal(toasts.some((t) => t.type === 'success' && t.message.includes('deleted')), true, 'success toast');

    setupDelete({ error: { message: 'permission denied' } });
    await MessageState.deleteMessage(MESSAGE, {});
    await settle();
    assert.equal(toasts.some((t) => t.type === 'error' && t.message.includes('permission denied')), true, 'failure is surfaced');
    assert.equal(pendingSize(), 0, 'a refused DELETE releases the guard');
});

test('a pending delete guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupDelete(gate.promise);

    const pending = MessageState.deleteMessage(MESSAGE, {});
    assert.equal(deleted.length, 1);
    assert.equal(pendingSize(), 1, 'user a has a pending DELETE');

    // Same-tab account switch: identical channel and message id, new account.
    signInAs('user-b');
    const other = MessageState.deleteMessage(MESSAGE, {});
    assert.equal(deleted.length, 2, 'the new account may delete the same message id');

    gate.resolve({});
    await Promise.all([pending, other]);
    await settle();
    assert.equal(pendingSize(), 0, 'both guards released');
});
