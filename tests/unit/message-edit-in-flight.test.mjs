// Regression: MessageState.editMessage (the PATCH behind window.editMessage)
// had no in-flight guard. A channel row, a thread row or a submit racing a
// repaint could issue the same PATCH twice, and a failed edit surfaced a
// generic toast even for a 409 conflict / expired edit window.
// Scalar/boolean assertions against controlled promises only -- no happy-dom
// DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

const win = new Window({ url: 'https://plexichat.example' });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

await import('../../src/js/modules/messages/message-state.js');
const MessageState = win.MessageState;

const CHANNEL = 'edit-guard-channel';
const MESSAGE = 'm1';

let patches = [];
let toasts = [];
let updates = 0;
let cancels = 0;

win.showToast = (message, type) => toasts.push({ message, type });
globalThis.showToast = win.showToast;
win.handleMessageUpdate = () => { updates += 1; };
win.cancelEdit = () => { cancels += 1; };

function signInAs(userId) {
    const state = {
        currentUser: userId == null ? null : { id: userId },
        currentChannel: { id: CHANNEL },
        messages: { [CHANNEL]: [{ id: MESSAGE, content: 'old', created_at: 1 }] },
    };
    globalThis.AppState = state;
    win.AppState = state;
    return state;
}

function setupEdit(result) {
    patches = [];
    toasts = [];
    globalThis.PlexiAPI = {
        editMessage: (channelId, messageId, content, expectedEditedAt) => {
            patches.push({ channelId, messageId, content, expectedEditedAt });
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
const pendingSize = () => MessageState._editing?.size ?? 0;

test('rapid repeated editMessage calls issue a single PATCH', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupEdit(gate.promise);

    const first = MessageState.editMessage(MESSAGE, 'new');
    const second = MessageState.editMessage(MESSAGE, 'new');
    const callsWhilePending = patches.length;
    const guardedWhilePending = pendingSize();

    gate.resolve({ id: MESSAGE, content: 'new' });
    await Promise.all([first, second]);
    await settle();

    assert.equal(callsWhilePending, 1, 'a second edit while one PATCH is in flight must not PATCH again');
    assert.equal(guardedWhilePending, 1, 'the in-flight guard tracks the pending PATCH');
    assert.equal(pendingSize(), 0, 'the guard is released once the request settles');
    assert.equal(updates, 1, 'the accepted edit is rendered once');
    assert.equal(cancels, 1, 'a successful save tears the edit state down');
});

test('a 409 conflict surfaces an actionable conflict message', async () => {
    signInAs('user-stable');
    setupEdit({ error: { code: 409, message: 'EDIT_CONFLICT' } });

    const result = await MessageState.editMessage(MESSAGE, 'new');
    await settle();

    assert.equal(result, null, 'a refused edit signals failure to the composer');
    assert.equal(toasts.some((t) => t.type === 'error' && /changed while you were editing/i.test(t.message)), true,
        'conflicts get a specific, actionable toast');
    assert.equal(pendingSize(), 0, 'a refused PATCH releases the guard');
});

test('an expired edit window gets its own message', async () => {
    signInAs('user-stable');
    setupEdit({ error: { code: 'EDIT_WINDOW_EXPIRED', message: 'edit window has passed' } });

    await MessageState.editMessage(MESSAGE, 'new');
    await settle();

    assert.equal(toasts.some((t) => t.type === 'error' && /edit window has passed/i.test(t.message)), true,
        'an expired edit window is named explicitly');
    assert.equal(pendingSize(), 0);
});

test('a pending edit guard does not leak across an account switch', async () => {
    signInAs('user-a');
    const gate = deferred();
    setupEdit(gate.promise);

    const pending = MessageState.editMessage(MESSAGE, 'new');
    assert.equal(patches.length, 1);
    assert.equal(pendingSize(), 1, 'user a has a pending PATCH');

    signInAs('user-b');
    const other = MessageState.editMessage(MESSAGE, 'new');
    assert.equal(patches.length, 2, 'the new account may edit the same message id');

    gate.resolve({ id: MESSAGE, content: 'new' });
    await Promise.all([pending, other]);
    await settle();
    assert.equal(pendingSize(), 0, 'both guards released');
});
